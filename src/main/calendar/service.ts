/** every layer for one range, each fenced so a failing one empties itself and says why; and the two writes the calendar makes */

import { createItem, getDb, getItemById, updateItem } from '../db'
import { notifyRenderer, readBoardConfig } from '../mcp/toolKit'
import {
  applyAutoDeclineConflicts,
  CALENDAR_LAYERS,
  type CalendarAnswer,
  type CalendarEntry,
  type CalendarLayer,
  type CalendarProblem,
  type CalendarQuery
} from '../../shared/calendar'
import type { CalendarResult, QuickAddInput } from '../../shared/calendarApi'
import type { Item } from '../../shared/types'
import { dueLockOf } from '../../shared/connections'
import { dueEntries, focusEntries, linkedRepositories, logEntries, renewalEntries, repeatEntries, type Range } from './sources'
import { commitEntries } from './commits'
import { subscribedEntries } from './icalStore'

const LAYERS = new Set<string>(CALENDAR_LAYERS.map(l => l.id))
// a year past either side of today is as far as anyone pages; past that a query is a mistake
const MAX_SPAN_MS = 400 * 86_400_000

const message = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export async function calendarEntries(query: CalendarQuery, now = Date.now()): Promise<CalendarResult<CalendarAnswer>> {
  const from = Number(query?.from)
  const to = Number(query?.to)
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > MAX_SPAN_MS) {
    return { ok: false, reason: 'That date range is not one the calendar can show.' }
  }
  const workspaces = Array.isArray(query.workspaces) ? query.workspaces.filter((w): w is string => typeof w === 'string') : null
  const layers = (Array.isArray(query.layers) ? query.layers : []).filter((l): l is CalendarLayer => LAYERS.has(l))
  const range: Range = { from, to }
  const entries: CalendarEntry[] = []
  const problems: CalendarProblem[] = []

  const run = (layer: CalendarLayer, fn: () => CalendarEntry[]): void => {
    try {
      entries.push(...fn())
    } catch (err) {
      console.error(`[calendar] The ${layer} layer failed:`, err)
      problems.push({ layer, message: message(err) })
    }
  }

  for (const layer of layers) {
    if (layer === 'due') run(layer, () => dueEntries(range, workspaces, now))
    else if (layer === 'repeats') run(layer, () => repeatEntries(range, workspaces))
    else if (layer === 'renewals') run(layer, () => renewalEntries(range, workspaces))
    else if (layer === 'focus') run(layer, () => focusEntries(range, workspaces))
    else if (layer === 'log') run(layer, () => logEntries(range, workspaces))
    else if (layer === 'commits') {
      try {
        const got = await commitEntries(range, linkedRepositories(workspaces))
        entries.push(...got.entries)
        for (const p of got.problems) problems.push({ layer, message: p })
      } catch (err) {
        problems.push({ layer, message: message(err) })
      }
    } else if (layer === 'events') {
      try {
        const got = subscribedEntries(from, to, workspaces)
        entries.push(...got.entries)
        for (const p of got.problems) problems.push({ layer, message: p })
      } catch (err) {
        problems.push({ layer, message: message(err) })
      }
    }
  }
  entries.sort((a, b) => a.start - b.start)
  return { ok: true, value: { entries: applyAutoDeclineConflicts(entries), problems } }
}

const movable = (item: Item | null): item is Item =>
  !!item && (item.type === 'card' || item.type === 'task') && item.status !== 'archived'

/** a whole day is midnight UTC exactly; any other finite number is a moment */
const validDue = (due: unknown): due is number => typeof due === 'number' && Number.isFinite(due) && due > 0

export function moveDue(itemId: unknown, due: unknown): CalendarResult<{ item: Item; previous: number | null }> {
  if (typeof itemId !== 'string' || !validDue(due)) return { ok: false, reason: 'That move was malformed.' }
  const before = getItemById(itemId)
  if (!movable(before)) return { ok: false, reason: 'That card or task can\'t be moved from the calendar.' }
  const locked = dueLockOf(before.metadata)
  if (locked) return { ok: false, reason: locked }
  const item = updateItem(getDb(), itemId, { due_at: due })
  notifyRenderer()
  return { ok: true, value: { item, previous: before.due_at } }
}

export function quickAdd(input: QuickAddInput): CalendarResult<Item> {
  const title = typeof input?.title === 'string' ? input.title.trim() : ''
  if (!title) return { ok: false, reason: 'Give it a title.' }
  if (input.type !== 'card' && input.type !== 'task') return { ok: false, reason: 'It has to be a card or a task.' }
  if (typeof input.context !== 'string' || !input.context) return { ok: false, reason: 'Pick a workspace for it.' }
  if (!validDue(input.due)) return { ok: false, reason: 'That date was malformed.' }
  const columns = readBoardConfig(input.context).columns
  const meta: Record<string, unknown> = {}
  if (typeof input.durationMinutes === 'number' && input.durationMinutes > 0) meta.durationMinutes = input.durationMinutes
  if (typeof input.color === 'string' && input.color) {
    meta.cover = { type: 'color', value: input.color, size: 'header' }
  }
  if (typeof input.reminderMinutes === 'number' && input.reminderMinutes >= 0) meta.reminderMinutes = input.reminderMinutes
  if (typeof input.calendarId === 'string' && input.calendarId) meta.calendarId = input.calendarId
  if (input.colorLabel && typeof input.colorLabel.name === 'string' && typeof input.colorLabel.color === 'string') {
    meta.colorLabel = { id: input.colorLabel.id, name: input.colorLabel.name, color: input.colorLabel.color }
  }
  if (input.eventKind === 'task' || input.eventKind === 'event' || input.eventKind === 'focus' || input.eventKind === 'ooo') {
    meta.eventKind = input.eventKind
    if (input.eventKind === 'focus' || input.eventKind === 'ooo') meta.availability = 'busy'
  }
  if (typeof input.location === 'string' && input.location.trim()) meta.location = input.location.trim().slice(0, 300)
  if (typeof input.conferencingLink === 'string' && input.conferencingLink.trim()) {
    meta.conferencingLink = input.conferencingLink.trim().slice(0, 500)
  }
  if (Array.isArray(input.attachments) && input.attachments.length > 0) {
    meta.attachments = input.attachments
      .filter(a => a && typeof a.name === 'string' && a.name.trim())
      .map(a => ({ name: a.name.trim().slice(0, 200), ...(typeof a.url === 'string' && a.url.trim() ? { url: a.url.trim().slice(0, 500) } : {}) }))
  }
  if (Array.isArray(input.guests) && input.guests.length > 0) {
    meta.guests = input.guests
      .filter(g => g && typeof g.name === 'string' && g.name.trim())
      .map(g => ({
        name: g.name.trim().slice(0, 120),
        ...(typeof g.email === 'string' && g.email.trim() ? { email: g.email.trim().slice(0, 200) } : {}),
        rsvp: g.rsvp === 'yes' || g.rsvp === 'no' || g.rsvp === 'maybe' ? g.rsvp : 'pending'
      }))
  }
  if (typeof input.autoDeclineConflicts === 'boolean') meta.autoDeclineConflicts = input.autoDeclineConflicts

  const item = createItem(getDb(), {
    type: input.type,
    context: input.context,
    title: title.slice(0, 500),
    body: typeof input.notes === 'string' ? input.notes.slice(0, 2000) : '',
    // a card in a column nobody owns is hidden, so the board's first
    status: input.type === 'card' ? columns[0]?.id ?? 'todo' : 'open',
    priority: 0,
    position: Date.now(),
    due_at: input.due,
    metadata: JSON.stringify(meta)
  })
  notifyRenderer()
  return { ok: true, value: item }
}
