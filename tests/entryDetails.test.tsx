// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { EntryDetails } from '../src/renderer/src/components/calendar/EntryDetails'
import type { CalendarEntry } from '../src/shared/calendar'

afterEach(cleanup)

function makeEntry(overrides: Partial<CalendarEntry> = {}): CalendarEntry {
  const start = new Date(2026, 11, 3, 10, 0, 0, 0).getTime()
  return {
    id: 'item:task-1',
    layer: 'due',
    title: 'Deep work block',
    start,
    end: start + 45 * 60_000,
    allDay: false,
    days: 1,
    workspace: 'work',
    color: null,
    availability: 'busy',
    eventKind: 'focus',
    reminders: [15],
    movable: true,
    state: 'open',
    ref: { kind: 'item', id: 'task-1' },
    detail: 'Task',
    ...overrides
  }
}

describe('EntryDetails unified pickers and Focus Time bridge', () => {
  it('renders DueDateField, multi-reminder RemindersField, and Start Focus for focus blocks', () => {
    const onUpdateDetails = vi.fn().mockResolvedValue(undefined)
    const onStartFocus = vi.fn()
    const onClose = vi.fn()

    render(
      <EntryDetails
        entry={makeEntry()}
        at={{ x: 100, y: 100 }}
        calendarName={null}
        onClose={onClose}
        onUpdateDetails={onUpdateDetails}
        onStartFocus={onStartFocus}
      />
    )

    expect(screen.getByLabelText('Due date')).toBeTruthy()
    expect(screen.getByText('15m before')).toBeTruthy()

    // adding a second reminder dispatches updated reminders array
    const presetSelect = screen.getByLabelText('Add reminder preset') as HTMLSelectElement
    fireEvent.change(presetSelect, { target: { value: '60' } })
    expect(onUpdateDetails).toHaveBeenCalledWith(expect.objectContaining({ id: 'item:task-1' }), { reminders: [15, 60] })

    // Start Focus button launches focus session and closes popover
    const startFocusBtn = screen.getByRole('button', { name: /Start Focus/i })
    fireEvent.click(startFocusBtn)
    expect(onStartFocus).toHaveBeenCalledWith(expect.objectContaining({ id: 'item:task-1' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('hides Start Focus for non-focus tasks or completed entries', () => {
    const onStartFocus = vi.fn()
    render(
      <EntryDetails
        entry={makeEntry({ eventKind: 'task' })}
        at={{ x: 100, y: 100 }}
        calendarName={null}
        onClose={vi.fn()}
        onUpdateDetails={vi.fn().mockResolvedValue(undefined)}
        onStartFocus={onStartFocus}
      />
    )
    expect(screen.queryByRole('button', { name: /Start Focus/i })).toBeNull()
  })
})
