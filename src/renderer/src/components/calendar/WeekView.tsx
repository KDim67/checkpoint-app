import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Building2, Home, MapPin, X } from 'lucide-react'
import EntryChip, { SlotView } from './EntryChip'
import { DayList, PendingTasksPopover } from './EntryDetails'
import Popover from './Popover'
import { cssVars, isEntryDrag, useCalendarActions } from './actions'
import { cellSlots, inTimeGrid, laneRow, layoutTimedDay, pendingOverdueEntries, weekdayNames, type DayContents } from './layout'
import {
  dayKey,
  entryDay,
  formatTzAbbrev,
  minutesOf,
  sameDay,
  type CalendarEntry,
  type DropTarget,
  type WorkingHoursSchedule,
  type WorkingLocationEntry,
  type WorkingLocationType
} from '../../../../shared/calendar'
import type { CalendarDay } from '../../../../shared/dueDate'

interface Props {
  days: CalendarDay[]
  today: CalendarDay
  weekStart: number
  contents: Map<string, DayContents>
  entries: CalendarEntry[]
  now: number
  label?: string
  hideWeekends?: boolean
  use24h?: boolean
  workStartHour?: number
  workEndHour?: number
  workingHours?: WorkingHoursSchedule
  workingLocations?: Record<string, WorkingLocationEntry>
  onSetWorkingLocation?: (dayKeyStr: string, loc: WorkingLocationEntry | null) => void
  secondaryTz?: string
  tertiaryTz?: string
  onDragCreate?: (day: CalendarDay, startMinutes: number, endMinutes: number, at: { x: number; y: number }) => void
  onSelectDay?: (day: CalendarDay) => void
}

const HOURS = Array.from({ length: 24 }, (_, h) => h)
const DAY_MINUTES = 24 * 60
const ALL_DAY_LIMIT = 3

/** pick initial scroll hour so opening Week/Day at midnight lands on working hours, not 12 AM–8 AM */
export function initialScrollHour(showsToday: boolean, nowMs: number, workStartHour: number): number {
  const workAnchor = Math.max(0, Math.min(20, workStartHour - 1))
  if (!showsToday) return workAnchor
  const nowHour = new Date(nowMs).getHours()
  if (nowHour < workAnchor) return workAnchor
  if (nowHour >= workAnchor + 6) return Math.max(workAnchor, Math.min(20, nowHour - 2))
  return workAnchor
}

const hourLabel = (h: number, use24h: boolean, tz?: string): string => {
  const d = new Date()
  d.setHours(h, 0, 0, 0)
  return d.toLocaleTimeString([], {
    hour: 'numeric',
    hour12: !use24h,
    ...(tz ? { timeZone: tz } : {})
  })
}

const isWeekendDay = (d: CalendarDay): boolean => {
  const dow = new Date(d.year, d.month, d.day).getDay()
  return dow === 0 || dow === 6
}

/** minutes into the day at the pointer, snapped to 15-min increments */
function minutesAt(event: React.MouseEvent<HTMLElement>): number {
  const rect = event.currentTarget.getBoundingClientRect()
  const raw = Math.max(0, Math.min(DAY_MINUTES - 15, ((event.clientY - rect.top) / rect.height) * DAY_MINUTES))
  return Math.round(raw / 15) * 15
}

export default function WeekView({
  days,
  today,
  weekStart,
  contents,
  entries,
  now,
  label = 'Week',
  hideWeekends = false,
  use24h = false,
  workStartHour = 9,
  workEndHour = 17,
  workingHours,
  workingLocations = {},
  onSetWorkingLocation,
  secondaryTz = '',
  tertiaryTz = '',
  onDragCreate,
  onSelectDay
}: Props): React.JSX.Element {
  const actions = useCalendarActions()
  const scroller = useRef<HTMLDivElement>(null)
  const [dropKey, setDropKey] = useState<string | null>(null)
  const [dropGuide, setDropGuide] = useState<{ dayKeyStr: string; minutes: number } | null>(null)
  const [allDayExpanded, setAllDayExpanded] = useState(false)
  const [dragRange, setDragRange] = useState<{ dayKeyStr: string; day: CalendarDay; startMin: number; endMin: number; moved: boolean } | null>(null)
  const [resizeState, setResizeState] = useState<{ entry: CalendarEntry; dayKeyStr: string; topMin: number; endMin: number } | null>(null)
  const [overflowPopover, setOverflowPopover] = useState<{ title: string; entries: CalendarEntry[]; at: { x: number; y: number } } | null>(null)
  const [pendingPopoverAt, setPendingPopoverAt] = useState<{ x: number; y: number } | null>(null)
  const [locationPicker, setLocationPicker] = useState<{ dayKeyStr: string; customText: string; at: { x: number; y: number } } | null>(null)
  const [isMobile, setIsMobile] = useState(() => (typeof window !== 'undefined' ? window.innerWidth <= 640 : false))

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(max-width: 640px)')
    const sync = () => setIsMobile(mq.matches)
    sync()
    mq.addEventListener?.('change', sync)
    return () => mq.removeEventListener?.('change', sync)
  }, [])

  const maxVisibleConcurrent = isMobile ? 2 : label === 'Day' ? 5 : 3
  const visible = useMemo(() => {
    const filtered = hideWeekends && days.length > 1 ? days.filter(d => !isWeekendDay(d)) : days
    return filtered.length > 0 ? filtered : days
  }, [days, hideWeekends])
  const tzCount = 1 + (secondaryTz ? 1 : 0) + (tertiaryTz ? 1 : 0)
  const gutterWidth = tzCount === 3 ? '124px' : tzCount === 2 ? '92px' : 'var(--cal-gutter)'
  const colTemplate = visible.length !== 7 || tzCount > 1
    ? `${gutterWidth} repeat(${visible.length}, minmax(0, 1fr))`
    : undefined
  const tzLabels = useMemo(() => {
    const nowDate = new Date(now)
    return [
      { zone: '', abbrev: formatTzAbbrev(undefined, nowDate) },
      ...(secondaryTz ? [{ zone: secondaryTz, abbrev: formatTzAbbrev(secondaryTz, nowDate) }] : []),
      ...(tertiaryTz ? [{ zone: tertiaryTz, abbrev: formatTzAbbrev(tertiaryTz, nowDate) }] : [])
    ]
  }, [now, secondaryTz, tertiaryTz])
  const names = useMemo(
    () => visible.map(d => new Date(d.year, d.month, d.day).toLocaleDateString(undefined, { weekday: 'short' })),
    [visible]
  )
  const showsToday = visible.some(d => sameDay(d, today))
  const pendingOverdue = useMemo(() => pendingOverdueEntries(entries, today), [entries, today])
  const allDayLanes = useMemo(
    () => laneRow(visible, day => (contents.get(dayKey(day))?.entries ?? []).filter(e =>
      !inTimeGrid(e) && !(sameDay(day, today) && e.state === 'late' && !sameDay(entryDay(e), today))
    )),
    [visible, contents, today]
  )

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const hour = initialScrollHour(showsToday, now, workStartHour)
    el.scrollTop = (el.scrollHeight / 24) * hour
    // once per view/range shown, not on every tick of the clock
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days[0]?.year, days[0]?.month, days[0]?.day, days.length, workStartHour])

  const dropZone = (key: string, target: (e: React.DragEvent<HTMLElement>) => DropTarget, dayKeyStr?: string) => ({
    'data-drop': dropKey === key ? 'true' : undefined,
    onDragOver: (e: React.DragEvent<HTMLElement>) => {
      if (!isEntryDrag(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      if (dropKey !== key) setDropKey(key)
      if (dayKeyStr) {
        const m = minutesAt(e)
        setDropGuide(prev => (prev?.dayKeyStr === dayKeyStr && prev.minutes === m ? prev : { dayKeyStr, minutes: m }))
      }
    },
    onDragLeave: (e: React.DragEvent<HTMLElement>) => {
      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return
      setDropKey(k => (k === key ? null : k))
      if (dayKeyStr) setDropGuide(prev => (prev?.dayKeyStr === dayKeyStr ? null : prev))
    },
    onDrop: (e: React.DragEvent<HTMLElement>) => {
      setDropKey(null)
      setDropGuide(null)
      actions.drop(target(e), e)
    }
  })

  const nowLabel = useMemo(
    () => new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: !use24h }),
    [now, use24h]
  )
  void weekdayNames(weekStart)

  return (
    <div className="cal-week" role="grid" aria-label={label}>
      <div className="cal-week-head" role="row" style={colTemplate ? { gridTemplateColumns: colTemplate } : undefined}>
        <div className="cal-gutter cal-tz-axis-head">
          {tzLabels.length > 1 && tzLabels.map((tz, idx) => (
            <span key={idx} className="cal-tz-axis-abbrev" title={tz.zone || 'Local time'}>{tz.abbrev}</span>
          ))}
        </div>
        {visible.map((day, i) => {
          const dk = dayKey(day)
          const loc = workingLocations[dk]
          const locIcon = loc?.type === 'office'
            ? <Building2 size={10} aria-hidden="true" />
            : loc?.type === 'home'
              ? <Home size={10} aria-hidden="true" />
              : <MapPin size={10} aria-hidden="true" />
          const locLabel = loc ? (loc.type === 'custom' ? (loc.label || 'Custom') : loc.type === 'office' ? 'Office' : 'Home') : null
          const isToday = sameDay(day, today)
          const dayLabel = new Date(day.year, day.month, day.day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
          return (
            <div key={dk} className="cal-week-day" role="columnheader" data-today={isToday ? 'true' : undefined}>
              {onSelectDay && visible.length > 1 ? (
                <button
                  type="button"
                  className="cal-week-day-top cal-week-day-btn"
                  title={`Open ${dayLabel} in Day view`}
                  aria-label={`Open ${dayLabel} in Day view`}
                  onClick={() => onSelectDay(day)}
                >
                  <span className="cal-weekday">{names[i]}</span>
                  <span className="cal-day-number" aria-current={isToday ? 'date' : undefined}>{day.day}</span>
                </button>
              ) : (
                <div className="cal-week-day-top">
                  <span className="cal-weekday">{names[i]}</span>
                  <span className="cal-day-number" aria-current={isToday ? 'date' : undefined}>{day.day}</span>
                </div>
              )}
              {onSetWorkingLocation && (
                <button
                  type="button"
                  className="cal-loc-badge"
                  data-set={loc ? 'true' : undefined}
                  aria-expanded={locationPicker?.dayKeyStr === dk}
                  title="Set working location (Office / Home / Custom)"
                  onMouseDown={e => e.stopPropagation()}
                  onClick={e => {
                    e.stopPropagation()
                    const r = e.currentTarget.getBoundingClientRect()
                    setLocationPicker(prev => (
                      prev?.dayKeyStr === dk
                        ? null
                        : { dayKeyStr: dk, customText: loc?.label ?? '', at: { x: r.left, y: r.bottom + 4 } }
                    ))
                  }}
                >
                  {locIcon}
                  <span>{locLabel ?? 'Location'}</span>
                </button>
              )}
            </div>
          )
        })}
      </div>

      <div className="cal-week-allday" role="row" style={colTemplate ? { gridTemplateColumns: colTemplate } : undefined}>
        <div className="cal-gutter cal-gutter-label">All day</div>
        {visible.map((day, column) => {
          const key = `allday:${dayKey(day)}`
          const cell = contents.get(dayKey(day))
          const { slots, hidden } = cellSlots(allDayLanes, column, allDayExpanded ? Infinity : ALL_DAY_LIMIT)
          const logs = cell?.counts.log?.length ?? 0
          const commits = cell?.counts.commits?.length ?? 0
          return (
            <div
              key={key}
              role="gridcell"
              className="cal-allday-cell"
              data-today={sameDay(day, today) && visible.length > 1 ? 'true' : undefined}
              aria-label={`All day, ${new Date(day.year, day.month, day.day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}`}
              onClick={e => actions.add({ day, minutes: null, allDayRow: true }, { x: e.clientX, y: e.clientY })}
              {...dropZone(key, () => ({ day, minutes: null, allDayRow: true }))}
            >
              {sameDay(day, today) && pendingOverdue.length > 0 && (
                <button
                  type="button"
                  className="cal-pending-pill"
                  onClick={e => {
                    e.stopPropagation()
                    const r = e.currentTarget.getBoundingClientRect()
                    setPendingPopoverAt({ x: r.left, y: r.bottom + 4 })
                  }}
                >
                  Pending tasks ({pendingOverdue.length})
                </button>
              )}
              {slots.map((slot, lane) => (
                <SlotView key={slot.kind === 'start' ? `${slot.segment.entry.id}:${key}` : `slot:${lane}`} slot={slot} />
              ))}
              {hidden > 0 && (
                <button type="button" className="cal-more" onClick={e => { e.stopPropagation(); setAllDayExpanded(true) }}>
                  +{hidden} more
                </button>
              )}
              {allDayExpanded && allDayLanes.length > ALL_DAY_LIMIT && column === 0 && (
                <button type="button" className="cal-more" onClick={e => { e.stopPropagation(); setAllDayExpanded(false) }}>
                  Show less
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
            </div>
          )
        })}
      </div>

      <div className="cal-week-scroll" ref={scroller}>
        <div className="cal-week-grid" style={colTemplate ? { gridTemplateColumns: colTemplate } : undefined}>
          <div className="cal-gutter cal-hours" aria-hidden="true">
            {HOURS.map(h => (
              <span key={h} className="cal-hour-label cal-hour-multi">
                {h === 0 ? '' : tzLabels.map((tz, idx) => (
                  <span key={idx} className="cal-hour-tz-cell">{hourLabel(h, use24h, tz.zone || undefined)}</span>
                ))}
              </span>
            ))}
          </div>
          {visible.map(day => {
            const dk = dayKey(day)
            const key = `time:${dk}`
            const isToday = sameDay(day, today)
            const activeDrag = dragRange && dragRange.dayKeyStr === dk ? dragRange : null
            const previewTop = activeDrag ? Math.min(activeDrag.startMin, activeDrag.endMin) : 0
            const previewLen = activeDrag ? Math.max(15, Math.abs(activeDrag.endMin - activeDrag.startMin)) : 0
            return (
              <div
                key={key}
                role="gridcell"
                className="cal-day-column"
                data-today={isToday && visible.length > 1 ? 'true' : undefined}
                data-weekend={isWeekendDay(day) ? 'true' : undefined}
                aria-label={new Date(day.year, day.month, day.day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
                onMouseDown={e => {
                  if (e.button !== 0 || e.target !== e.currentTarget) return
                  const m = minutesAt(e)
                  setDragRange({ dayKeyStr: dk, day, startMin: m, endMin: m, moved: false })
                }}
                onMouseMove={e => {
                  if (resizeState && resizeState.dayKeyStr === dk) {
                    const m = minutesAt(e)
                    setResizeState(prev => prev ? { ...prev, endMin: Math.max(prev.topMin + 15, m) } : null)
                    return
                  }
                  if (!dragRange || dragRange.dayKeyStr !== dk) return
                  const m = minutesAt(e)
                  setDragRange(prev => prev ? { ...prev, endMin: m, moved: prev.moved || Math.abs(m - prev.startMin) >= 15 } : null)
                }}
                onMouseUp={e => {
                  if (resizeState && resizeState.dayKeyStr === dk) {
                    const { entry: resizedEntry, topMin, endMin } = resizeState
                    setResizeState(null)
                    actions.resize?.(resizedEntry, Math.max(15, endMin - topMin))
                    return
                  }
                  if (dragRange && dragRange.dayKeyStr === dk) {
                    const { startMin, endMin, moved } = dragRange
                    setDragRange(null)
                    if (moved && onDragCreate) {
                      const start = Math.min(startMin, endMin)
                      const end = Math.max(start + 15, Math.max(startMin, endMin))
                      onDragCreate(day, start, end, { x: e.clientX, y: e.clientY })
                    }
                    return
                  }
                  setDragRange(null)
                }}
                onDoubleClick={e => {
                  if (e.target !== e.currentTarget) return
                  actions.add({ day, minutes: minutesAt(e), allDayRow: false }, { x: e.clientX, y: e.clientY })
                }}
                {...dropZone(key, e => ({ day, minutes: minutesAt(e), allDayRow: false }), dk)}
              >
                {(() => {
                  const dow = new Date(day.year, day.month, day.day).getDay()
                  const shifts = workingHours
                    ? (workingHours[dow] ?? [])
                    : [{ startHour: workStartHour, endHour: workEndHour }]
                  const sorted = [...shifts]
                    .filter(s => s.endHour > s.startHour)
                    .sort((a, b) => a.startHour - b.startHour)
                  const outsideBands: { start: number; end: number }[] = []
                  let cursor = 0
                  for (const s of sorted) {
                    if (s.startHour > cursor) outsideBands.push({ start: cursor, end: s.startHour })
                    cursor = Math.max(cursor, s.endHour)
                  }
                  if (cursor < 24) outsideBands.push({ start: cursor, end: 24 })
                  return (
                    <>
                      {sorted.map((s, idx) => (
                        <div
                          key={`wh:${idx}`}
                          className="cal-work-hours"
                          aria-hidden="true"
                          style={{
                            top: `${(s.startHour / 24) * 100}%`,
                            height: `${((s.endHour - s.startHour) / 24) * 100}%`
                          }}
                        />
                      ))}
                      {outsideBands.map((b, idx) => (
                        <div
                          key={`out:${idx}`}
                          className="cal-outside-work-hours"
                          aria-hidden="true"
                          style={{
                            top: `${(b.start / 24) * 100}%`,
                            height: `${((b.end - b.start) / 24) * 100}%`
                          }}
                        />
                      ))}
                    </>
                  )
                })()}
                {dropGuide && dropGuide.dayKeyStr === dk && (
                  <div
                    className="cal-drop-guide"
                    aria-hidden="true"
                    style={{ top: `${(dropGuide.minutes / DAY_MINUTES) * 100}%` }}
                  >
                    <span className="cal-drop-guide-pill">
                      {new Date(2026, 0, 1, Math.floor(dropGuide.minutes / 60), dropGuide.minutes % 60).toLocaleTimeString([], {
                        hour: 'numeric',
                        minute: '2-digit',
                        hour12: !use24h
                      })}
                    </span>
                  </div>
                )}
                {activeDrag && activeDrag.moved && (
                  <div
                    className="cal-drag-preview"
                    aria-hidden="true"
                    style={{
                      top: `${(previewTop / DAY_MINUTES) * 100}%`,
                      height: `${(previewLen / DAY_MINUTES) * 100}%`
                    }}
                  >
                    <span className="cal-drag-preview-label">
                      {new Date(2026, 0, 1, Math.floor(previewTop / 60), previewTop % 60).toLocaleTimeString([], {
                        hour: 'numeric',
                        minute: '2-digit',
                        hour12: !use24h
                      })}
                      {' – '}
                      {new Date(2026, 0, 1, Math.floor((previewTop + previewLen) / 60), (previewTop + previewLen) % 60).toLocaleTimeString([], {
                        hour: 'numeric',
                        minute: '2-digit',
                        hour12: !use24h
                      })}
                    </span>
                  </div>
                )}
                {(() => {
                  const { placed, overflows } = layoutTimedDay(entries, day, maxVisibleConcurrent)
                  const dayLabel = new Date(day.year, day.month, day.day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
                  return (
                    <>
                      {placed.map(p => {
                        const activeResize = resizeState && resizeState.dayKeyStr === dk && resizeState.entry.id === p.entry.id ? resizeState : null
                        const effectiveHeight = activeResize ? Math.max(15, activeResize.endMin - p.top) : p.height
                        const canResize = p.entry.movable && p.entry.ref.kind === 'item' && Boolean(actions.resize)
                        return (
                          <React.Fragment key={`${p.entry.id}:${key}`}>
                            <EntryChip
                              entry={p.entry}
                              block
                              compact={effectiveHeight <= 45}
                              style={cssVars({
                                '--cal-top': `${(p.top / DAY_MINUTES) * 100}%`,
                                '--cal-height': `${(effectiveHeight / DAY_MINUTES) * 100}%`,
                                '--cal-left': `${p.leftPct}%`,
                                '--cal-width': `${p.widthPct}%`,
                                '--cal-z': String(p.zIndex)
                              })}
                            />
                            {canResize && (
                              <div
                                className="cal-block-resize"
                                aria-hidden="true"
                                title="Drag to resize duration"
                                style={{
                                  top: `calc(${((p.top + effectiveHeight) / DAY_MINUTES) * 100}% - 4px)`,
                                  left: `${p.leftPct}%`,
                                  width: `${p.widthPct}%`
                                }}
                                onMouseDown={e => {
                                  if (e.button !== 0) return
                                  e.preventDefault()
                                  e.stopPropagation()
                                  setResizeState({ entry: p.entry, dayKeyStr: dk, topMin: p.top, endMin: p.top + effectiveHeight })
                                }}
                              />
                            )}
                          </React.Fragment>
                        )
                      })}
                      {overflows.map(ov => {
                        const hiddenCount = Math.max(1, ov.entries.length - Math.max(1, maxVisibleConcurrent - 1))
                        return (
                          <button
                            key={ov.id}
                            type="button"
                            className="cal-timed-more"
                            style={cssVars({
                              '--cal-top': `${(ov.top / DAY_MINUTES) * 100}%`,
                              '--cal-height': `${(ov.height / DAY_MINUTES) * 100}%`,
                              '--cal-left': `${ov.leftPct}%`,
                              '--cal-width': `${ov.widthPct}%`,
                              '--cal-z': String(ov.zIndex)
                            })}
                            onClick={e => {
                              e.stopPropagation()
                              const r = e.currentTarget.getBoundingClientRect()
                              setOverflowPopover({ title: dayLabel, entries: ov.entries, at: { x: r.left, y: r.bottom + 4 } })
                            }}
                          >
                            +{hiddenCount} more
                          </button>
                        )
                      })}
                    </>
                  )
                })()}
                {isToday && (
                  <div className="cal-now" aria-hidden="true" style={cssVars({ '--cal-top': `${(minutesOf(now) / DAY_MINUTES) * 100}%` })}>
                    <span className="cal-now-pill">{nowLabel}</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      {overflowPopover && (
        <DayList
          title={overflowPopover.title}
          entries={overflowPopover.entries}
          at={overflowPopover.at}
          onClose={() => setOverflowPopover(null)}
        />
      )}
      {pendingPopoverAt && pendingOverdue.length > 0 && (
        <PendingTasksPopover
          entries={pendingOverdue}
          at={pendingPopoverAt}
          onClose={() => setPendingPopoverAt(null)}
        />
      )}
      {locationPicker && onSetWorkingLocation && (
        <Popover
          at={locationPicker.at}
          label="Set working location"
          className="cal-loc-popover"
          onClose={() => setLocationPicker(null)}
        >
          <div className="cal-loc-popover-head">
            <span className="cal-loc-popover-title">Working location</span>
            <button
              type="button"
              className="cal-loc-close-btn"
              aria-label="Close working location"
              title="Close (Esc)"
              onClick={() => setLocationPicker(null)}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
          <div className="row-4px" style={{ marginBottom: '6px' }}>
            {(['office', 'home'] as WorkingLocationType[]).map(t => {
              const active = workingLocations[locationPicker.dayKeyStr]?.type === t
              return (
                <button
                  key={t}
                  type="button"
                  className="renewal-filter"
                  aria-pressed={active}
                  onClick={() => {
                    onSetWorkingLocation(locationPicker.dayKeyStr, { type: t })
                    setLocationPicker(null)
                  }}
                >
                  {t === 'office' ? 'Office' : 'Home'}
                </button>
              )
            })}
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                onSetWorkingLocation(locationPicker.dayKeyStr, null)
                setLocationPicker(null)
              }}
            >
              Clear
            </button>
          </div>
          <form
            className="row-4px"
            onSubmit={e => {
              e.preventDefault()
              const labelText = locationPicker.customText.trim()
              if (!labelText) return
              onSetWorkingLocation(locationPicker.dayKeyStr, { type: 'custom', label: labelText })
              setLocationPicker(null)
            }}
          >
            <input
              className="cal-input cal-input-compact"
              placeholder="Custom location…"
              value={locationPicker.customText}
              onChange={e => setLocationPicker(prev => prev ? { ...prev, customText: e.target.value } : null)}
            />
            <button type="submit" className="btn-primary" style={{ padding: '2px 8px', fontSize: 'var(--text-2xs)' }}>Set</button>
          </form>
        </Popover>
      )}
    </div>
  )
}
