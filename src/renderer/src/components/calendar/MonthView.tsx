import React, { useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { SlotView } from './EntryChip'
import { PendingTasksPopover } from './EntryDetails'
import { isEntryDrag, useCalendarActions } from './actions'
import { cellSlots, laneRow, pendingOverdueEntries, weekdayNames, type DayContents } from './layout'
import { dayKey, entryDay, formatDuration, sameDay, type CalendarEntry } from '../../../../shared/calendar'
import type { CalendarDay } from '../../../../shared/dueDate'

interface Props {
  days: CalendarDay[]
  month: number | null
  today: CalendarDay
  weekStart: number
  contents: Map<string, DayContents>
  density?: 'comfortable' | 'compact'
  hideWeekends?: boolean
}

/** past this the cell offers the rest in a list, so a busy day keeps the grid's shape */
const CHIPS_COMFORTABLE = 3
const CHIPS_COMPACT = 5

const longDate = (d: CalendarDay): string =>
  new Date(d.year, d.month, d.day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

const isWeekendDay = (d: CalendarDay): boolean => {
  const dow = new Date(d.year, d.month, d.day).getDay()
  return dow === 0 || dow === 6
}

export default function MonthView({ days, month, today, weekStart, contents, density = 'comfortable', hideWeekends = false }: Props): React.JSX.Element {
  const chipsLimit = density === 'compact' ? CHIPS_COMPACT : CHIPS_COMFORTABLE
  const actions = useCalendarActions()
  const [dropKey, setDropKey] = useState<string | null>(null)
  const [pendingAt, setPendingAt] = useState<{ x: number; y: number } | null>(null)
  const allNames = weekdayNames(weekStart)
  const visibleCols = useMemo(
    () => allNames.map((n, i) => ({ name: n, idx: i, dow: (weekStart + i) % 7 }))
      .filter(c => !hideWeekends || (c.dow !== 0 && c.dow !== 6)),
    [allNames, weekStart, hideWeekends]
  )
  const gridStyle = hideWeekends ? { gridTemplateColumns: `repeat(${visibleCols.length}, minmax(0, 1fr))` } : undefined

  const pendingOverdue = useMemo(() => {
    const todayEntries = contents.get(dayKey(today))?.entries ?? []
    return pendingOverdueEntries(todayEntries, today)
  }, [contents, today])
  const bundlePending = pendingOverdue.length >= 2

  // focus shows as one total here; the week draws each session
  const rows = useMemo(() => Array.from({ length: Math.ceil(days.length / 7) }, (_, r) =>
    laneRow(days.slice(r * 7, r * 7 + 7), day => {
      const list = (contents.get(dayKey(day))?.entries ?? []).filter(e => e.layer !== 'focus')
      if (bundlePending && sameDay(day, today)) {
        return list.filter((e: CalendarEntry) => !(e.state === 'late' && !sameDay(entryDay(e), today)))
      }
      return list
    })
  ), [days, contents, bundlePending, today])

  return (
    <div className="cal-month" role="grid" aria-label="Month">
      <div className="cal-month-head" role="row" style={gridStyle}>
        {visibleCols.map(c => <div key={c.name} className="cal-weekday" role="columnheader">{c.name}</div>)}
      </div>
      <div className="cal-month-body" style={gridStyle}>
        {days.map((day, i) => {
          if (hideWeekends && isWeekendDay(day)) return null
          const key = dayKey(day)
          const cell = contents.get(key)
          const { slots, hidden } = cellSlots(rows[Math.floor(i / 7)] ?? [], i % 7, chipsLimit)
          const logs = cell?.counts.log?.length ?? 0
          const commits = cell?.counts.commits?.length ?? 0
          const isToday = sameDay(day, today)
          const deletableItems = (cell?.entries ?? []).filter(e => e.ref.kind === 'item')
          const dateLabel = longDate(day)
          return (
            <div
              key={key}
              role="gridcell"
              className="cal-month-cell"
              data-outside={month !== null && day.month !== month ? 'true' : undefined}
              data-today={isToday ? 'true' : undefined}
              data-weekend={isWeekendDay(day) ? 'true' : undefined}
              data-drop={dropKey === key ? 'true' : undefined}
              aria-label={dateLabel}
              onClick={e => actions.add({ day, minutes: null, allDayRow: false }, { x: e.clientX, y: e.clientY })}
              onDragOver={e => {
                if (!isEntryDrag(e)) return
                e.preventDefault()
                e.dataTransfer.dropEffect = 'move'
                if (dropKey !== key) setDropKey(key)
              }}
              onDragLeave={e => {
                if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
                setDropKey(k => (k === key ? null : k))
              }}
              onDrop={e => {
                setDropKey(null)
                actions.drop({ day, minutes: null, allDayRow: false }, e)
              }}
            >
              <div className="cal-cell-head">
                <span className="cal-day-number" aria-current={isToday ? 'date' : undefined}>{day.day}</span>
                <div className="cal-cell-head-actions">
                  {deletableItems.length >= 2 && actions.deleteEntries && (
                    <button
                      type="button"
                      className="cal-cell-clear-btn"
                      title={`Delete all ${deletableItems.length} items`}
                      aria-label={`Delete all ${deletableItems.length} items on ${dateLabel}`}
                      onClick={e => {
                        e.stopPropagation()
                        actions.deleteEntries?.(deletableItems, dateLabel)
                      }}
                    >
                      <Trash2 size={11} aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    className="cal-cell-add-btn"
                    title={`Add item on ${dateLabel}`}
                    aria-label={`Add item on ${dateLabel}`}
                    onClick={e => {
                      e.stopPropagation()
                      const r = e.currentTarget.getBoundingClientRect()
                      actions.add({ day, minutes: null, allDayRow: false }, { x: r.left, y: r.bottom + 4 })
                    }}
                  >
                    <Plus size={12} aria-hidden="true" />
                  </button>
                </div>
              </div>
              {isToday && bundlePending && (
                <button
                  type="button"
                  className="cal-pending-pill"
                  onClick={e => {
                    e.stopPropagation()
                    const r = e.currentTarget.getBoundingClientRect()
                    setPendingAt({ x: r.left, y: r.bottom + 4 })
                  }}
                >
                  Pending tasks ({pendingOverdue.length})
                </button>
              )}
              {slots.map((slot, lane) => (
                <SlotView key={slot.kind === 'start' ? `${slot.segment.entry.id}:${key}` : `slot:${lane}`} slot={slot} />
              ))}
              {cell && cell.focusMs > 0 && (
                <button type="button" className="cal-count" data-layer="focus" onClick={e => { e.stopPropagation(); actions.showDay(day, e.currentTarget) }}>
                  {formatDuration(cell.focusMs)} focus
                </button>
              )}
              {logs > 0 && (
                <button type="button" className="cal-count" data-layer="log" onClick={e => { e.stopPropagation(); actions.showDay(day, e.currentTarget) }}>
                  {logs === 1 ? '1 log entry' : `${logs} log entries`}
                </button>
              )}
              {commits > 0 && (
                <button type="button" className="cal-count" data-layer="commits" onClick={e => { e.stopPropagation(); actions.showDay(day, e.currentTarget) }}>
                  {commits === 1 ? '1 commit' : `${commits} commits`}
                </button>
              )}
              {hidden > 0 && (
                <button type="button" className="cal-more" onClick={e => { e.stopPropagation(); actions.showDay(day, e.currentTarget) }}>
                  {hidden} more
                </button>
              )}
            </div>
          )
        })}
      </div>
      {pendingAt && pendingOverdue.length > 0 && (
        <PendingTasksPopover
          entries={pendingOverdue}
          at={pendingAt}
          onClose={() => setPendingAt(null)}
        />
      )}
    </div>
  )
}
