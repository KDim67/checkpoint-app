// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { CalendarActionsContext, type CalendarActions } from '../src/renderer/src/components/calendar/actions'
import { byDay, findOverlappingIds, layoutTimedDay, MIN_VISUAL_MINUTES, pendingOverdueEntries, visibleDays } from '../src/renderer/src/components/calendar/layout'
import WeekView from '../src/renderer/src/components/calendar/WeekView'
import MonthView from '../src/renderer/src/components/calendar/MonthView'
import AgendaView from '../src/renderer/src/components/calendar/AgendaView'
import type { CalendarEntry } from '../src/shared/calendar'
import { allDay, type CalendarDay } from '../src/shared/dueDate'

afterEach(cleanup)

const TODAY: CalendarDay = { year: 2026, month: 9, day: 14 }
const at = (day: number, hour: number, min = 0): number => new Date(2026, 9, day, hour, min, 0, 0).getTime()

const makeTask = (id: string, title: string, start: number, end: number | null, extra: Partial<CalendarEntry> = {}): CalendarEntry => ({
  id: `item:${id}`,
  layer: 'due',
  title,
  start,
  end,
  allDay: false,
  days: 1,
  workspace: 'work',
  color: null,
  availability: 'free',
  movable: true,
  state: 'open',
  ref: { kind: 'item', id },
  detail: 'Task',
  ...extra
})

const makeEvent = (id: string, title: string, start: number, end: number): CalendarEntry => ({
  id: `event:${id}`,
  layer: 'events',
  title,
  start,
  end,
  allDay: false,
  days: 1,
  workspace: null,
  color: '#3b82f6',
  movable: false,
  state: null,
  ref: { kind: 'event', calendarId: 'cal-1', uid: id },
  detail: null
})

function stubActions(overrides: Partial<CalendarActions> = {}): CalendarActions {
  return {
    open: vi.fn(),
    showDay: vi.fn(),
    add: vi.fn(),
    drop: vi.fn(),
    nudge: vi.fn(),
    toggleDone: vi.fn(),
    reschedule: vi.fn(),
    colorOf: e => e.color ?? '#888',
    workspaceLabel: () => null,
    ...overrides
  }
}

describe('calendar spatial overlap engine & high-density readability', () => {
  it('1. splits two tasks with identical start and end times equally side-by-side (with high-priority left-aligned)', () => {
    const a = makeTask('a', 'Normal sync', at(14, 10, 0), at(14, 11, 0), { priority: 0 })
    const b = makeTask('b', 'Urgent review', at(14, 10, 0), at(14, 11, 0), { priority: 3 })
    const { placed, overflows } = layoutTimedDay([a, b], TODAY, 3)

    expect(overflows).toHaveLength(0)
    expect(placed).toHaveLength(2)
    expect(placed[0].entry.id).toBe('item:b')
    expect(placed[0].leftPct).toBe(0)
    expect(placed[0].widthPct).toBe(50)
    expect(placed[1].entry.id).toBe('item:a')
    expect(placed[1].leftPct).toBe(50)
    expect(placed[1].widthPct).toBe(50)
  })

  it('2. layers three staggered overlapping tasks so shorter later blocks cascade in front of the 3h block', () => {
    const long3h = makeTask('long', 'Deep Architecture (3h)', at(14, 9, 0), at(14, 12, 0))
    const mid1h = makeTask('mid', 'Design Sync (1h)', at(14, 9, 30), at(14, 10, 30))
    const short30m = makeTask('short', 'Quick Check-in (30m)', at(14, 9, 45), at(14, 10, 15))

    const { placed, overflows } = layoutTimedDay([long3h, mid1h, short30m], TODAY, 3)
    expect(overflows).toHaveLength(0)
    const byId = Object.fromEntries(placed.map(p => [p.entry.id, p]))

    // 3h behind, 1h middle, 30m on top; later starts indent right
    expect(byId['item:long'].leftPct).toBe(0)
    expect(byId['item:mid'].leftPct).toBeGreaterThan(byId['item:long'].leftPct)
    expect(byId['item:short'].leftPct).toBeGreaterThanOrEqual(byId['item:mid'].leftPct)
    expect(byId['item:mid'].zIndex).toBeGreaterThan(byId['item:long'].zIndex)
    expect(byId['item:short'].zIndex).toBeGreaterThan(byId['item:mid'].zIndex)
    expect(byId['item:short'].widthPct).toBeGreaterThanOrEqual(55)
  })

  it('3. enforces density caps (Week=3, Day=5, Mobile=2) for six simultaneous tasks and opens +N more popover with checkboxes', () => {
    const six = Array.from({ length: 6 }, (_, i) =>
      makeTask(`s${i}`, `Standup ${i + 1}`, at(14, 10, 0), at(14, 11, 0), { priority: i === 5 ? 3 : 0 })
    )

    const weekLayout = layoutTimedDay(six, TODAY, 3)
    expect(weekLayout.placed).toHaveLength(2)
    expect(weekLayout.overflows).toHaveLength(1)
    expect(weekLayout.overflows[0].entries).toHaveLength(6)
    expect(weekLayout.placed[0].entry.title).toBe('Standup 6') // high priority preserved

    const dayLayout = layoutTimedDay(six, TODAY, 5)
    expect(dayLayout.placed).toHaveLength(4)
    expect(dayLayout.overflows).toHaveLength(1)

    const mobileLayout = layoutTimedDay(six, TODAY, 2)
    expect(mobileLayout.placed).toHaveLength(1)
    expect(mobileLayout.overflows).toHaveLength(1)

    // UI check in WeekView + clicking +4 more pill
    const actions = stubActions()
    const days = visibleDays('week', TODAY, 1)
    const contents = byDay(six, days, TODAY)
    render(
      <CalendarActionsContext.Provider value={actions}>
        <WeekView days={days} today={TODAY} weekStart={1} contents={contents} entries={six} now={at(14, 8)} />
      </CalendarActionsContext.Provider>
    )

    const moreBtn = screen.getByRole('button', { name: '+4 more' })
    fireEvent.click(moreBtn)
    const dialog = screen.getByRole('dialog')
    for (let i = 1; i <= 6; i++) {
      expect(within(dialog).getByText(`Standup ${i}`)).toBeTruthy()
    }
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Mark Standup 1 done/i }))
    expect(actions.toggleDone).toHaveBeenCalledTimes(1)
  })

  it('4. prevents false overlap splitting on four back-to-back 15-minute tasks while preserving readable min height', () => {
    const backToBack = [
      makeTask('b1', 'Q1 Slot', at(14, 10, 0), at(14, 10, 15)),
      makeTask('b2', 'Q2 Slot', at(14, 10, 15), at(14, 10, 30)),
      makeTask('b3', 'Q3 Slot', at(14, 10, 30), at(14, 10, 45)),
      makeTask('b4', 'Q4 Slot', at(14, 10, 45), at(14, 11, 0))
    ]
    const { placed, overflows } = layoutTimedDay(backToBack, TODAY, 3)

    expect(overflows).toHaveLength(0)
    expect(placed).toHaveLength(4)
    for (const p of placed) {
      expect(p.column).toBe(0)
      expect(p.columns).toBe(1)
      expect(p.leftPct).toBe(0)
      expect(p.widthPct).toBe(100)
      expect(p.height).toBeGreaterThanOrEqual(MIN_VISUAL_MINUTES)
    }
    expect(findOverlappingIds(backToBack).size).toBe(0)
  })

  it('5. caps 8 all-day tasks at 3 + expandable toggle and bundles 5 overdue tasks into Today Pending tasks (5) popover', () => {
    const eightAllDay = Array.from({ length: 8 }, (_, i) =>
      makeTask(`ad${i}`, `All-day task ${i + 1}`, allDay(TODAY), null, { allDay: true })
    )
    const fiveOverdue = Array.from({ length: 5 }, (_, i) => {
      const pastDay = { year: 2026, month: 9, day: 8 + i }
      return makeTask(`od${i}`, `Overdue ${i + 1}`, allDay(pastDay), null, { allDay: true, state: 'late' })
    })
    const all = [...eightAllDay, ...fiveOverdue]
    expect(pendingOverdueEntries(all, TODAY)).toHaveLength(5)

    const actions = stubActions()
    const days = visibleDays('week', TODAY, 1)
    const contents = byDay(all, days, TODAY)

    render(
      <CalendarActionsContext.Provider value={actions}>
        <WeekView days={days} today={TODAY} weekStart={1} contents={contents} entries={all} now={at(14, 9)} />
      </CalendarActionsContext.Provider>
    )

    // All-day cap shows 3 rows and +5 more expander
    const expandBtn = screen.getByRole('button', { name: '+5 more' })
    fireEvent.click(expandBtn)
    expect(screen.getByText('All-day task 8')).toBeTruthy()

    // Overdue tasks bundled into Pending tasks (5) on Today
    const pendingBtn = screen.getByRole('button', { name: 'Pending tasks (5)' })
    fireEvent.click(pendingBtn)
    const dialog = screen.getByRole('dialog', { name: 'Pending tasks (5)' })
    for (let i = 1; i <= 5; i++) {
      expect(within(dialog).getByText(`Overdue ${i}`)).toBeTruthy()
    }
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Complete Overdue 1' }))
    expect(actions.toggleDone).toHaveBeenCalledWith(fiveOverdue[0])
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Today' })[0])
    expect(actions.reschedule).toHaveBeenCalledWith(fiveOverdue[0], 'today')
  })

  it('distinguishes tasks (checkbox + free default) from events, bundles overdue in Month, and marks Overlaps in Agenda', () => {
    const t1 = makeTask('t1', 'Write spec', at(14, 14, 0), at(14, 15, 0))
    const ev = makeEvent('e1', 'Team Sync', at(14, 14, 30), at(14, 15, 30))
    const overdueA = makeTask('oa', 'Old A', allDay({ year: 2026, month: 9, day: 10 }), null, { allDay: true, state: 'late' })
    const overdueB = makeTask('ob', 'Old B', allDay({ year: 2026, month: 9, day: 11 }), null, { allDay: true, state: 'late' })
    const entries = [t1, ev, overdueA, overdueB]

    const days = visibleDays('month', TODAY, 1)
    const contents = byDay(entries, days, TODAY)
    const actions = stubActions()

    const { unmount } = render(
      <CalendarActionsContext.Provider value={actions}>
        <AgendaView days={[TODAY]} today={TODAY} contents={contents} />
      </CalendarActionsContext.Provider>
    )
    expect(screen.getAllByText('Overlaps')).toHaveLength(2)
    expect(screen.getByRole('checkbox', { name: 'Mark Write spec done' })).toBeTruthy()
    expect(t1.availability).toBe('free')
    unmount()

    render(
      <CalendarActionsContext.Provider value={actions}>
        <MonthView days={days} month={TODAY.month} today={TODAY} weekStart={1} contents={contents} />
      </CalendarActionsContext.Provider>
    )
    expect(screen.getByRole('button', { name: 'Pending tasks (2)' })).toBeTruthy()
  })
})
