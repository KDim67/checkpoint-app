// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { CalendarEntry, CalendarQuery } from '../src/shared/calendar'

const mockState = vi.hoisted(() => ({
  entries: [] as CalendarEntry[],
  updatedItems: [] as Array<{ id: string; patch: Record<string, unknown> }>,
  savedSettings: new Map<string, unknown>()
}))

vi.mock('../src/renderer/src/data/calendar', () => {
  const ok = <T,>(value: T) => ({ ok: true as const, value })
  return {
    entries: vi.fn(async (_q: CalendarQuery) => ok({ entries: [...mockState.entries], problems: [] })),
    move: vi.fn(async (id: string, due: number) => ok({ item: { id }, previous: due })),
    quickAdd: vi.fn(async (input: { title: string }) => ok({ id: 'new', title: input.title })),
    subscriptions: vi.fn(async () => ok([])),
    refresh: vi.fn(async () => ok(false)),
    onChanged: () => () => {}
  }
})

vi.mock('../src/renderer/src/data/items', () => ({
  readItems: vi.fn(async () =>
    mockState.entries
      .filter(e => e.ref.kind === 'item')
      .map(e => ({
        id: e.ref.kind === 'item' ? e.ref.id : e.id,
        type: 'task',
        context: 'work',
        title: e.title,
        body: '',
        status: e.state === 'done' ? 'done' : 'open',
        priority: 1,
        position: 0,
        due_at: e.start,
        metadata: '{}'
      }))
  ),
  updateItem: vi.fn(async (id: string, patch: Record<string, unknown>) => {
    mockState.updatedItems.push({ id, patch })
    return { id, ...patch }
  }),
  deleteItem: vi.fn(async () => true),
  createItem: vi.fn(async (p: Record<string, unknown>) => ({ id: 'restored', ...p }))
}))

vi.mock('../src/renderer/src/lib/settings', () => ({
  getEnumSetting: vi.fn(async (_k: string, _allowed: string[], fallback: string) => fallback),
  getJsonSetting: vi.fn(async (k: string, fallback: unknown) => (mockState.savedSettings.has(k) ? mockState.savedSettings.get(k) : fallback)),
  getBoolSetting: vi.fn(async (_k: string, fallback: boolean) => fallback),
  setStringSetting: vi.fn(async (k: string, v: unknown) => { mockState.savedSettings.set(k, v) }),
  setJsonSetting: vi.fn(async (k: string, v: unknown) => { mockState.savedSettings.set(k, v) }),
  setBoolSetting: vi.fn(async (k: string, v: unknown) => { mockState.savedSettings.set(k, v) })
}))

import CalendarView from '../src/renderer/src/components/CalendarView'
import CalendarPrefsMenu from '../src/renderer/src/components/calendar/CalendarPrefsMenu'
import AgendaView from '../src/renderer/src/components/calendar/AgendaView'
import WeekView, { initialScrollHour } from '../src/renderer/src/components/calendar/WeekView'
import { EntryContextMenu } from '../src/renderer/src/components/calendar/EntryDetails'
import { CalendarActionsContext, type CalendarActions } from '../src/renderer/src/components/calendar/actions'
import { byDay, visibleDays } from '../src/renderer/src/components/calendar/layout'
import { ToastProvider } from '../src/renderer/src/components/ui/Toast'
import { useAppStore } from '../src/renderer/src/store/appStore'
import { allDay, localDayOf } from '../src/shared/dueDate'

const today = localDayOf(Date.now())

const makeItem = (id: string, title: string): CalendarEntry => ({
  id: `item:${id}`,
  layer: 'due',
  title,
  start: allDay(today),
  end: null,
  allDay: true,
  days: 1,
  workspace: 'work',
  color: null,
  calendarId: 'work',
  movable: true,
  state: 'open',
  ref: { kind: 'item', id },
  detail: 'Task'
})

beforeEach(() => {
  mockState.entries = [
    makeItem('t1', 'Design Sync'),
    makeItem('t2', 'Architecture Spec'),
    makeItem('t3', 'Release Checklist')
  ]
  mockState.updatedItems = []
  mockState.savedSettings.clear()
  useAppStore.setState({
    activeWorkspace: 'work',
    availableWorkspaces: ['work'],
    workspaceList: [{ slug: 'work', name: 'Work', color: '#10b981' }]
  })
})

afterEach(cleanup)

describe('Calendar feedback and polish', () => {
  it('renders view switcher in Day -> Week -> Month -> Year -> Custom -> Agenda order', async () => {
    await act(async () => {
      render(<ToastProvider><CalendarView /></ToastProvider>)
    })
    const group = screen.getByRole('radiogroup', { name: 'View' })
    const labels = within(group).getAllByRole('radio').map(btn => btn.textContent?.trim())
    expect(labels).toEqual(['Day', 'Week', 'Month', 'Year', 'Custom', 'Agenda'])
  })

  it('supports Ctrl+click multi-select, Escape clear, and instant bulk delete with single Undo toast', async () => {
    await act(async () => {
      render(<ToastProvider><CalendarView /></ToastProvider>)
    })

    const chip1 = screen.getByRole('button', { name: 'Design Sync, Task' })
    const chip2 = screen.getByRole('button', { name: 'Architecture Spec, Task' })

    fireEvent.click(chip1, { ctrlKey: true })
    expect(chip1.getAttribute('data-selected')).toBe('true')
    expect(chip1.querySelector('.cal-chip-selected-badge')).not.toBeNull()
    expect(screen.getByText('1 selected')).toBeTruthy()

    // Once selection mode is active, clicking another item selects it too
    fireEvent.click(chip2)
    expect(chip2.getAttribute('data-selected')).toBe('true')
    expect(screen.getByText('2 selected')).toBeTruthy()

    // Escape clears selection
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: 'Bulk calendar actions' })).toBeNull()

    // Re-select both and click bulk Delete
    fireEvent.click(chip1, { ctrlKey: true })
    fireEvent.click(chip2)
    const bar = screen.getByRole('region', { name: 'Bulk calendar actions' })
    await act(async () => {
      fireEvent.click(within(bar).getByRole('button', { name: 'Delete' }))
    })

    expect(mockState.updatedItems.filter(u => u.patch.status === 'archived').map(u => u.id).sort()).toEqual(['t1', 't2'])
    expect(screen.getByText('Moved 2 items to Trash')).toBeTruthy()

    // Undo restores both items
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    })
    expect(mockState.updatedItems.filter(u => u.patch.status === 'open').map(u => u.id).sort()).toEqual(['t1', 't2'])
  })

  it('deletes all items on a Month day cell in one click via the Clear day button', async () => {
    await act(async () => {
      render(<ToastProvider><CalendarView /></ToastProvider>)
    })

    const clearBtn = screen.getByRole('button', { name: /Delete all 3 items on/ })
    await act(async () => {
      fireEvent.click(clearBtn)
    })

    expect(mockState.updatedItems.filter(u => u.patch.status === 'archived').map(u => u.id).sort()).toEqual(['t1', 't2', 't3'])
    expect(screen.getByText(/Moved 3 items from .* to Trash/)).toBeTruthy()
  })

  it('toggles Working Location popover closed on Location pill re-click and explicit X button, and marks Today header cleanly', () => {
    const onSetLoc = vi.fn()
    const days = visibleDays('week', today, 0)
    const contents = byDay([], days, today)
    const actions: CalendarActions = {
      open: vi.fn(),
      showDay: vi.fn(),
      add: vi.fn(),
      drop: vi.fn(),
      nudge: vi.fn(),
      colorOf: () => '#888',
      workspaceLabel: () => null
    }

    const { container } = render(
      <CalendarActionsContext.Provider value={actions}>
        <WeekView
          days={days}
          today={today}
          weekStart={0}
          contents={contents}
          entries={[]}
          now={Date.now()}
          workingLocations={{}}
          onSetWorkingLocation={onSetLoc}
        />
      </CalendarActionsContext.Provider>
    )

    // Today column header wraps both weekday and day number together inside .cal-week-day[data-today="true"]
    const todayHeader = container.querySelector('.cal-week-day[data-today="true"]')
    expect(todayHeader).not.toBeNull()
    expect(todayHeader?.querySelector('.cal-week-day-top .cal-weekday')).not.toBeNull()
    expect(todayHeader?.querySelector('.cal-week-day-top .cal-day-number[aria-current="date"]')).not.toBeNull()

    // Open Location popover, then toggle it closed by clicking the same Location pill
    const locButtons = screen.getAllByRole('button', { name: 'Location' })
    fireEvent.click(locButtons[0])
    expect(screen.getByRole('dialog', { name: 'Set working location' })).toBeTruthy()
    expect(locButtons[0].getAttribute('aria-expanded')).toBe('true')

    fireEvent.click(locButtons[0])
    expect(screen.queryByRole('dialog', { name: 'Set working location' })).toBeNull()
    expect(locButtons[0].getAttribute('aria-expanded')).toBe('false')

    // Re-open and close using the explicit X button
    fireEvent.click(locButtons[0])
    expect(screen.getByRole('dialog', { name: 'Set working location' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close working location' }))
    expect(screen.queryByRole('dialog', { name: 'Set working location' })).toBeNull()
  })

  it('renders right-click context menu with aligned icons, section dividers, Del hint, and keyboard navigation', () => {
    const entry = makeItem('t1', 'Design Sync')
    const onClose = vi.fn()
    const onDelete = vi.fn(async () => {})
    const onReschedule = vi.fn(async () => {})

    render(
      <EntryContextMenu
        entry={entry}
        at={{ x: 100, y: 100 }}
        onClose={onClose}
        onOpenDetails={vi.fn()}
        onToggleDone={vi.fn(async () => {})}
        onReschedule={onReschedule}
        onConvertType={vi.fn(async () => {})}
        onDuplicate={vi.fn(async () => {})}
        onOpenSource={vi.fn()}
        onDelete={onDelete}
      />
    )

    const menu = screen.getByRole('menu', { name: 'Actions for Design Sync' })
    const items = within(menu).getAllByRole('menuitem')
    expect(items.length).toBeGreaterThanOrEqual(9)
    // Every menu item has a dedicated aligned icon slot
    for (const item of items) {
      expect(item.querySelector('.cal-menu-icon')).not.toBeNull()
    }
    // Section dividers separate Primary / Reschedule / Item actions / Destructive
    expect(within(menu).getAllByRole('separator').length).toBe(3)
    expect(within(menu).getByText('Del')).toBeTruthy()

    // First item receives focus on open, ArrowDown / ArrowUp / End / Home move focus cleanly
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(menu, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    fireEvent.keyDown(menu, { key: 'End' })
    expect(document.activeElement).toBe(items[items.length - 1])
    fireEvent.keyDown(menu, { key: 'Home' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(menu, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items[items.length - 1])
  })

  it('computes working-hours initial scroll hour instead of midnight in Week/Day view', () => {
    const lateNight = new Date(2026, 11, 6, 1, 45).getTime()
    const midMorning = new Date(2026, 11, 6, 10, 30).getTime()
    const lateAfternoon = new Date(2026, 11, 6, 17, 30).getTime()

    expect(initialScrollHour(true, lateNight, 9)).toBe(8)
    expect(initialScrollHour(true, midMorning, 9)).toBe(8)
    expect(initialScrollHour(true, lateAfternoon, 9)).toBe(15)
    expect(initialScrollHour(false, lateNight, 10)).toBe(9)
  })

  it('drills into Day view when clicking a Week day header and tints Today column', async () => {
    await act(async () => {
      render(<ToastProvider><CalendarView /></ToastProvider>)
    })

    // Switch to Week view
    await act(async () => {
      fireEvent.click(screen.getByRole('radio', { name: 'Week' }))
    })

    const todayCol = document.querySelector('.cal-day-column[data-today="true"]')
    const todayAllDay = document.querySelector('.cal-allday-cell[data-today="true"]')
    expect(todayCol).not.toBeNull()
    expect(todayAllDay).not.toBeNull()

    // Click a day header button in Week view -> jumps into Day view
    const headerBtns = screen.getAllByRole('button', { name: /Open .* in Day view/ })
    expect(headerBtns.length).toBe(7)
    await act(async () => {
      fireEvent.click(headerBtns[2])
    })
    expect(screen.getByRole('radio', { name: 'Day' }).getAttribute('aria-checked')).toBe('true')
  })

  it('shows active filter count badge, quick clear, Escape clearing, and keyboard shortcuts popover', async () => {
    await act(async () => {
      render(<ToastProvider><CalendarView /></ToastProvider>)
    })

    const searchInput = screen.getByRole('searchbox', { name: 'Filter calendar' }) as HTMLInputElement
    fireEvent.change(searchInput, { target: { value: 'Design' } })

    const filtersBtn = screen.getByRole('button', { name: 'Advanced search' })
    expect(filtersBtn.getAttribute('data-active')).toBe('true')
    expect(within(filtersBtn).getByText('1')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeTruthy()

    // Quick clear button resets active filters
    fireEvent.click(screen.getByRole('button', { name: 'Clear all calendar filters' }))
    expect(searchInput.value).toBe('')
    expect(filtersBtn.getAttribute('data-active')).toBeNull()

    // Escape outside input clears active filters as well
    fireEvent.change(searchInput, { target: { value: 'Release' } })
    expect(filtersBtn.getAttribute('data-active')).toBe('true')
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(searchInput.value).toBe('')

    // Keyboard shortcuts button opens the shortcuts popover
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
    expect(screen.getByRole('dialog', { name: 'Calendar keyboard shortcuts' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close shortcuts' }))
    expect(screen.queryByRole('dialog', { name: 'Calendar keyboard shortcuts' })).toBeNull()
  })

  it('renders CalendarPrefsMenu with custom switches, segmented controls, and close button', () => {
    const onClose = vi.fn()
    const onDensity = vi.fn()
    const onWeekStart = vi.fn()
    render(
      <CalendarPrefsMenu
        at={{ x: 120, y: 80 }}
        density="comfortable"
        showCompleted
        hideWeekends={false}
        use24h={false}
        weekStartPref="mon"
        workStartHour={9}
        workEndHour={17}
        secondaryTz=""
        allWorkspaces
        onDensity={onDensity}
        onShowCompleted={vi.fn()}
        onHideWeekends={vi.fn()}
        onUse24h={vi.fn()}
        onWeekStart={onWeekStart}
        onWorkHours={vi.fn()}
        onSecondaryTz={vi.fn()}
        onAllWorkspaces={vi.fn()}
        onClose={onClose}
      />
    )

    expect(screen.getByRole('radio', { name: 'Comfort' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('radio', { name: 'Compact' }).getAttribute('aria-checked')).toBe('false')
    expect(screen.getByRole('radio', { name: 'Mon' }).getAttribute('aria-checked')).toBe('true')

    fireEvent.click(screen.getByRole('radio', { name: 'Compact' }))
    expect(onDensity).toHaveBeenCalledWith('compact')

    fireEvent.click(screen.getByRole('button', { name: 'Close view options' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('opens QuickAdd from the Month cell header + button', async () => {
    await act(async () => {
      render(<ToastProvider><CalendarView /></ToastProvider>)
    })

    const addBtns = screen.getAllByRole('button', { name: /^Add item on / })
    expect(addBtns.length).toBeGreaterThan(20)
    fireEvent.click(addBtns[0])
    expect(screen.getByRole('dialog', { name: 'Add to the calendar' })).toBeTruthy()
  })

  it('supports Agenda scope filtering, Hide repeats toggle, and inline triage actions', () => {
    const deleteEntries = vi.fn()
    const reschedule = vi.fn()
    const actions: CalendarActions = {
      open: vi.fn(),
      showDay: vi.fn(),
      add: vi.fn(),
      drop: vi.fn(),
      nudge: vi.fn(),
      reschedule,
      deleteEntries,
      colorOf: () => '#38bdf8',
      workspaceLabel: () => null
    }
    const ghostRepeat: CalendarEntry = {
      id: 'repeat:r1',
      layer: 'repeats',
      title: 'Weekly Team Standup',
      start: allDay(today),
      end: null,
      allDay: true,
      days: 1,
      workspace: 'work',
      color: null,
      movable: false,
      state: 'ghost',
      detail: 'Repeating',
      ref: { kind: 'recurrence', id: 'r1' }
    }
    const lateItem: CalendarEntry = { ...makeItem('t-late', 'Ship v1.2.2'), state: 'late' }
    const days = visibleDays('agenda', today, 0)
    const contents = byDay([lateItem, ghostRepeat], days, today)

    render(
      <CalendarActionsContext.Provider value={actions}>
        <AgendaView days={days} today={today} contents={contents} />
      </CalendarActionsContext.Provider>
    )

    expect(screen.getByText('Ship v1.2.2')).toBeTruthy()
    expect(screen.getByText('Weekly Team Standup')).toBeTruthy()

    // Hide repeats collapses repeating ghosts so real items stand out
    fireEvent.click(screen.getByRole('button', { name: /Hide repeats/i }))
    expect(screen.queryByText('Weekly Team Standup')).toBeNull()
    expect(screen.getByText('Ship v1.2.2')).toBeTruthy()

    // Inline quick actions trigger reschedule & delete
    fireEvent.click(screen.getByRole('button', { name: 'Tomorrow' }))
    expect(reschedule).toHaveBeenCalledWith(lateItem, 'tomorrow')
    fireEvent.click(screen.getByRole('button', { name: 'Delete Ship v1.2.2' }))
    expect(deleteEntries).toHaveBeenCalledWith([lateItem])
  })
})
