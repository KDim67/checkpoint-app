import type Database from 'better-sqlite3'
import { getDb } from './connection'
import { getItemById, updateItem } from './items'
import { normalizeSubtasks, type Subtask } from '../../shared/subtasks'
import type { Item } from '../../shared/types'

export interface SubtaskRow {
  id: string
  item_id: string
  title: string
  done: number
  position: number
  created_at: number
}

export interface CardChecklistEntry {
  id: string
  text: string
  done: boolean
}

function parseCardMeta(metadata: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(metadata || '{}')
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // non-JSON metadata is treated as empty
  }
  return {}
}

export function readCardChecklist(metadata: string): CardChecklistEntry[] {
  const meta = parseCardMeta(metadata)
  if (!Array.isArray(meta.checklist)) return []
  const out: CardChecklistEntry[] = []
  for (const raw of meta.checklist) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const entry = raw as Record<string, unknown>
    const id = typeof entry.id === 'string' ? entry.id.trim() : ''
    const text = typeof entry.text === 'string' ? entry.text.trim() : ''
    if (!id || !text) continue
    out.push({ id, text, done: entry.done === true })
  }
  return out
}

export function getItemSubtasks(item: Pick<Item, 'id' | 'type' | 'metadata'>): Subtask[] {
  if (item.type !== 'card') return normalizeSubtasks(getSubtasks(item.id))
  const checklist = readCardChecklist(item.metadata)
  const seen = new Set(checklist.map(entry => entry.id))
  const out: Subtask[] = checklist.map((entry, idx) => ({
    id: entry.id,
    itemId: item.id,
    title: entry.text,
    done: entry.done,
    position: (idx + 1) * 1000
  }))
  // Include any unmigrated rows in subtasks table so reads never drop them
  for (const row of normalizeSubtasks(getSubtasks(item.id))) {
    if (!seen.has(row.id)) out.push(row)
  }
  return out
}

export function addCardChecklistItem(cardId: string, entry: CardChecklistEntry): boolean {
  const card = getItemById(cardId)
  if (!card || card.type !== 'card') return false
  const meta = parseCardMeta(card.metadata)
  const checklist = [
    ...readCardChecklist(card.metadata),
    { id: entry.id, text: entry.text, done: entry.done }
  ]
  updateItem(getDb(), cardId, { metadata: JSON.stringify({ ...meta, checklist }) })
  return true
}

export function findCardChecklistItem(subtaskId: string): { card: Item; entry: CardChecklistEntry } | null {
  if (!subtaskId) return null
  // Use instr instead of LIKE so wildcard characters in ids cannot match broadly
  const candidates = getDb()
    .prepare(`SELECT id FROM items WHERE type = 'card' AND instr(metadata, ?) > 0`)
    .all(subtaskId) as Array<{ id: string }>
  for (const row of candidates) {
    const card = getItemById(row.id)
    if (!card) continue
    const entry = readCardChecklist(card.metadata).find(e => e.id === subtaskId)
    if (entry) return { card, entry }
  }
  return null
}

export function updateCardChecklistItemDone(cardId: string, subtaskId: string, done: boolean): boolean {
  const card = getItemById(cardId)
  if (!card || card.type !== 'card') return false
  const meta = parseCardMeta(card.metadata)
  const list = readCardChecklist(card.metadata)
  if (!list.some(e => e.id === subtaskId)) return false
  const updated = list.map(e => (e.id === subtaskId ? { ...e, done } : e))
  updateItem(getDb(), cardId, { metadata: JSON.stringify({ ...meta, checklist: updated }) })
  return true
}

export function deleteCardChecklistItem(cardId: string, subtaskId: string): boolean {
  const card = getItemById(cardId)
  if (!card || card.type !== 'card') return false
  const meta = parseCardMeta(card.metadata)
  const list = readCardChecklist(card.metadata)
  const next = list.filter(e => e.id !== subtaskId)
  if (next.length === list.length) return false
  updateItem(getDb(), cardId, { metadata: JSON.stringify({ ...meta, checklist: next }) })
  return true
}

export function migrateCardSubtasksToChecklist(db: Database.Database): void {
  const rows = db
    .prepare(
      `SELECT s.id, s.item_id, s.title, s.done
       FROM subtasks s
       JOIN items i ON i.id = s.item_id
       WHERE i.type = 'card'
       ORDER BY s.item_id, s.position, s.created_at`
    )
    .all() as Array<{ id: string; item_id: string; title: string; done: number }>
  if (rows.length === 0) return

  const byCard = new Map<string, Array<{ id: string; title: string; done: number }>>()
  for (const row of rows) {
    const group = byCard.get(row.item_id) ?? []
    group.push({ id: row.id, title: row.title, done: row.done })
    byCard.set(row.item_id, group)
  }

  const readMeta = db.prepare(`SELECT metadata FROM items WHERE id = ?`)
  const writeMeta = db.prepare(`UPDATE items SET metadata = ?, updated_at = ? WHERE id = ?`)
  const removeSubtask = db.prepare(`DELETE FROM subtasks WHERE id = ?`)
  const now = Date.now()

  db.transaction(() => {
    for (const [cardId, cardRows] of byCard) {
      const card = readMeta.get(cardId) as { metadata: string } | undefined
      if (!card) continue
      const meta = parseCardMeta(card.metadata)
      const checklist = readCardChecklist(card.metadata)
      const seen = new Set(checklist.map(entry => entry.id))
      for (const row of cardRows) {
        if (!seen.has(row.id)) {
          seen.add(row.id)
          checklist.push({ id: row.id, text: row.title, done: row.done === 1 })
        }
        removeSubtask.run(row.id)
      }
      writeMeta.run(JSON.stringify({ ...meta, checklist }), now, cardId)
    }
  })()
}

export function getSubtaskById(id: string): SubtaskRow | null {
  const row = getDb().prepare(`SELECT * FROM subtasks WHERE id = ?`).get(id) as SubtaskRow | undefined
  return row ?? null
}

export function getSubtasks(itemId: string): SubtaskRow[] {
  return getDb()
    .prepare(`SELECT * FROM subtasks WHERE item_id = ? ORDER BY position, created_at`)
    .all(itemId) as SubtaskRow[]
}

export function insertSubtask(row: SubtaskRow): void {
  getDb()
    .prepare(
      `INSERT INTO subtasks (id, item_id, title, done, position, created_at)
       VALUES (@id, @item_id, @title, @done, @position, @created_at)`
    )
    .run(row)
}

export function updateSubtask(id: string, patch: { title?: string; done?: boolean; position?: number }): void {
  const sets: string[] = []
  const args: Record<string, unknown> = { id }
  if (patch.title !== undefined) { sets.push('title = @title'); args.title = patch.title }
  if (patch.done !== undefined) { sets.push('done = @done'); args.done = patch.done ? 1 : 0 }
  if (patch.position !== undefined) { sets.push('position = @position'); args.position = patch.position }
  if (sets.length === 0) return
  getDb().prepare(`UPDATE subtasks SET ${sets.join(', ')} WHERE id = @id`).run(args)
}

export function deleteSubtask(id: string): void {
  getDb().prepare(`DELETE FROM subtasks WHERE id = ?`).run(id)
}
