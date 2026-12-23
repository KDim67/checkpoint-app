import type { Item } from '../../../../shared/types'
import { dueDeadline, isAllDay } from '../../../../shared/dueDate'

const MINUTE_MS = 60_000

function itemEndDeadline(item: Pick<Item, 'due_at' | 'metadata'>): number | null {
  if (item.due_at === null) return null
  if (!isAllDay(item.due_at)) {
    try {
      const meta = JSON.parse(item.metadata || '{}') as { durationMinutes?: unknown }
      if (typeof meta.durationMinutes === 'number' && meta.durationMinutes > 0) {
        return item.due_at + meta.durationMinutes * MINUTE_MS
      }
    } catch {
      // fall back to dueDeadline
    }
  }
  return dueDeadline(item.due_at)
}

export function isItemDueDatePassed(item: Pick<Item, 'due_at' | 'metadata'>, now: number = Date.now()): boolean {
  const deadline = itemEndDeadline(item)
  return deadline !== null && now > deadline
}

export function isFocusEligible(item: Pick<Item, 'status' | 'due_at' | 'metadata'>, now: number = Date.now()): boolean {
  if (item.status === 'done' || item.status === 'archived') return false
  return !isItemDueDatePassed(item, now)
}

export interface ReconcileOptions {
  dropDone?: boolean
  now?: number
}

/** deleted, archived, or past-due items drop out; surviving items refresh to latest state */
export function reconcileSelectedTasks(
  selected: Item[],
  live: Item[],
  options: ReconcileOptions = {}
): Item[] {
  if (selected.length === 0) return selected

  const now = options.now ?? Date.now()
  const byId = new Map(live.map(item => [item.id, item]))
  const reconciled: Item[] = []
  for (const task of selected) {
    const current = byId.get(task.id)
    if (!current) continue
    if (current.status === 'archived') continue
    if (options.dropDone && current.status === 'done') continue
    if (current.status !== 'done' && isItemDueDatePassed(current, now)) continue
    reconciled.push(current)
  }

  // same array when unchanged, so no re-render on every board mutation
  if (reconciled.length === selected.length && reconciled.every((t, i) => t === selected[i])) {
    return selected
  }
  return reconciled
}
