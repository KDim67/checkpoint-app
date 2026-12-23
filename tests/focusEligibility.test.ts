import { describe, expect, it } from 'vitest'
import { allDay, moment } from '../src/shared/dueDate'
import type { Item } from '../src/shared/types'
import {
  isFocusEligible,
  isItemDueDatePassed,
  reconcileSelectedTasks
} from '../src/renderer/src/components/focus/reconcileTasks'

const makeItem = (over: Partial<Item> = {}): Item => ({
  id: 'i1',
  type: 'task',
  context: 'work',
  title: 'Sample',
  body: '',
  status: 'open',
  priority: 0,
  position: 0,
  created_at: 0,
  updated_at: 0,
  due_at: null,
  metadata: '{}',
  ...over
})

describe('isItemDueDatePassed', () => {
  it('returns false when there is no due date', () => {
    expect(isItemDueDatePassed(makeItem({ due_at: null }), Date.now())).toBe(false)
  })

  it('keeps an all-day item eligible until after end of its local day', () => {
    const due = allDay({ year: 2026, month: 11, day: 24 })
    const item = makeItem({ due_at: due })
    const lateThatDay = new Date(2026, 11, 24, 23, 59, 59, 0).getTime()
    const afterMidnight = new Date(2026, 11, 25, 0, 0, 1, 0).getTime()

    expect(isItemDueDatePassed(item, lateThatDay)).toBe(false)
    expect(isItemDueDatePassed(item, afterMidnight)).toBe(true)
  })

  it('uses exact timestamp for timed items without durationMinutes', () => {
    const start = moment(new Date(2026, 11, 24, 14, 0, 0, 0))
    const item = makeItem({ due_at: start })

    expect(isItemDueDatePassed(item, start - 1000)).toBe(false)
    expect(isItemDueDatePassed(item, start + 1000)).toBe(true)
  })

  it('respects durationMinutes on timed calendar blocks', () => {
    const start = moment(new Date(2026, 11, 24, 14, 0, 0, 0))
    const item = makeItem({ due_at: start, metadata: JSON.stringify({ durationMinutes: 60 }) })

    expect(isItemDueDatePassed(item, start + 30 * 60_000)).toBe(false)
    expect(isItemDueDatePassed(item, start + 61 * 60_000)).toBe(true)
  })
})

describe('isFocusEligible', () => {
  const now = new Date(2026, 11, 24, 12, 0, 0, 0).getTime()
  const futureDue = moment(new Date(2026, 11, 25, 12, 0, 0, 0))
  const pastDue = moment(new Date(2026, 11, 24, 11, 0, 0, 0))

  it('allows open items with no due date or a future due date', () => {
    expect(isFocusEligible(makeItem({ status: 'open', due_at: null }), now)).toBe(true)
    expect(isFocusEligible(makeItem({ status: 'open', due_at: futureDue }), now)).toBe(true)
  })

  it('excludes archived, done, and past-due items', () => {
    expect(isFocusEligible(makeItem({ status: 'archived', due_at: futureDue }), now)).toBe(false)
    expect(isFocusEligible(makeItem({ status: 'done', due_at: futureDue }), now)).toBe(false)
    expect(isFocusEligible(makeItem({ status: 'open', due_at: pastDue }), now)).toBe(false)
  })
})

describe('reconcileSelectedTasks', () => {
  const now = new Date(2026, 11, 24, 12, 0, 0, 0).getTime()
  const futureDue = moment(new Date(2026, 11, 25, 12, 0, 0, 0))
  const pastDue = moment(new Date(2026, 11, 24, 10, 0, 0, 0))

  it('drops deleted, archived, and past-due open items', () => {
    const keep = makeItem({ id: 'keep', status: 'open', due_at: futureDue })
    const deleted = makeItem({ id: 'deleted', status: 'open', due_at: futureDue })
    const archived = makeItem({ id: 'archived', status: 'open', due_at: futureDue })
    const overdue = makeItem({ id: 'overdue', status: 'open', due_at: futureDue })

    const live = [
      keep,
      makeItem({ id: 'archived', status: 'archived', due_at: futureDue }),
      makeItem({ id: 'overdue', status: 'open', due_at: pastDue })
    ]

    expect(reconcileSelectedTasks([keep, deleted, archived, overdue], live, { now })).toEqual([keep])
  })

  it('drops done items in setup mode and keeps them during active or retro sessions', () => {
    const done = makeItem({ id: 'done', status: 'done', due_at: pastDue })
    const open = makeItem({ id: 'open', status: 'open', due_at: futureDue })
    const live = [done, open]

    expect(reconcileSelectedTasks([done, open], live, { dropDone: true, now })).toEqual([open])
    expect(reconcileSelectedTasks([done, open], live, { dropDone: false, now })).toEqual([done, open])
  })

  it('returns the exact same array reference when nothing changed', () => {
    const item = makeItem({ id: 'same', status: 'open', due_at: futureDue })
    const selected = [item]

    expect(reconcileSelectedTasks(selected, [item], { dropDone: true, now })).toBe(selected)
  })
})
