import React, { useMemo, useState } from 'react'
import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CalendarDays,
  Check,
  GitCommitHorizontal,
  MapPin,
  NotebookPen,
  Plus,
  Repeat,
  Timer,
  Trash2,
  Users
} from 'lucide-react'
import { cssVars, useCalendarActions } from './actions'
import { AGENDA_DAYS, findOverlappingIds, type DayContents } from './layout'
import { dayKey, sameDay, type CalendarEntry } from '../../../../shared/calendar'
import { DAY_MS, localDayOf, type CalendarDay } from '../../../../shared/dueDate'
import { PRIORITY_COLORS } from '../../lib/priority'

interface Props {
  days: CalendarDay[]
  today: CalendarDay
  contents: Map<string, DayContents>
  use24h?: boolean
}

type AgendaScope = 'all' | 'week' | 'today' | 'overdue'

const LAYER_ICONS: Partial<Record<CalendarEntry['layer'], React.ReactNode>> = {
  repeats: <Repeat size={13} aria-hidden="true" />,
  renewals: <CalendarClock size={13} aria-hidden="true" />,
  focus: <Timer size={13} aria-hidden="true" />,
  log: <NotebookPen size={13} aria-hidden="true" />,
  commits: <GitCommitHorizontal size={13} aria-hidden="true" />
}

const formatTimeRange = (entry: CalendarEntry, use24h: boolean): { primary: string; secondary?: string } => {
  if (entry.allDay) return { primary: 'All day' }
  const fmt = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: !use24h })
  if (entry.end && entry.end > entry.start) {
    return { primary: fmt(entry.start), secondary: fmt(entry.end) }
  }
  return { primary: fmt(entry.start) }
}

const longDayLabel = (d: CalendarDay): string =>
  new Date(d.year, d.month, d.day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })

/** Scannable chronological agenda with quick scope filters, repeat-noise toggle, and inline triage actions */
export default function AgendaView({ days, today, contents, use24h = false }: Props): React.JSX.Element {
  const actions = useCalendarActions()
  const [scope, setScope] = useState<AgendaScope>('all')
  const [hideRepeats, setHideRepeats] = useState(false)

  const tomorrow = useMemo(() => localDayOf(new Date(today.year, today.month, today.day, 12).getTime() + DAY_MS), [today])

  const rawDays = useMemo(() => {
    return days
      .map((day, index) => {
        const cell = contents.get(dayKey(day))
        const all = [...(cell?.entries ?? []), ...(cell?.counts.log ?? []), ...(cell?.counts.commits ?? [])]
        return { day, index, entries: all }
      })
      .filter(d => d.entries.length > 0)
  }, [days, contents])

  const stats = useMemo(() => {
    let total = 0
    let overdue = 0
    let repeats = 0
    for (const d of rawDays) {
      for (const e of d.entries) {
        total++
        if (e.state === 'late') overdue++
        if (e.layer === 'repeats' || e.state === 'ghost') repeats++
      }
    }
    return { total, overdue, repeats }
  }, [rawDays])

  const visibleDays = useMemo(() => {
    return rawDays
      .filter(d => {
        if (scope === 'today') return sameDay(d.day, today)
        if (scope === 'week') return d.index < 7
        return true
      })
      .map(d => {
        const filtered = d.entries.filter(e => {
          if (hideRepeats && (e.layer === 'repeats' || e.state === 'ghost')) return false
          if (scope === 'overdue') return e.state === 'late'
          return true
        })
        return { day: d.day, entries: filtered, overlaps: findOverlappingIds(filtered) }
      })
      .filter(d => d.entries.length > 0)
  }, [rawDays, scope, hideRepeats, today])

  const visibleItemCount = useMemo(
    () => visibleDays.reduce((acc, d) => acc + d.entries.length, 0),
    [visibleDays]
  )

  if (rawDays.length === 0) {
    return (
      <div className="cal-agenda-shell">
        <div className="cal-agenda-empty-card">
          <span className="cal-agenda-empty-icon" aria-hidden="true">
            <CalendarDays size={22} />
          </span>
          <div className="cal-agenda-empty-title">Your schedule is clear</div>
          <p className="cal-agenda-empty-sub">Nothing scheduled in the next {AGENDA_DAYS} days from here.</p>
          <button
            type="button"
            className="btn-primary"
            onClick={e => {
              const r = e.currentTarget.getBoundingClientRect()
              actions.add({ day: today, minutes: null, allDayRow: false }, { x: r.left, y: r.bottom + 4 })
            }}
          >
            <span className="row-4px"><Plus size={14} aria-hidden="true" />Add item</span>
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="cal-agenda-shell">
      <div className="cal-agenda-bar" role="region" aria-label="Agenda filters">
        <div className="cal-agenda-scopes" role="radiogroup" aria-label="Agenda range">
          {([
            { id: 'all', label: 'All', count: stats.total },
            { id: 'week', label: 'Next 7 days' },
            { id: 'today', label: 'Today' },
            ...(stats.overdue > 0 ? [{ id: 'overdue' as const, label: 'Late', count: stats.overdue, danger: true }] : [])
          ] as Array<{ id: AgendaScope; label: string; count?: number; danger?: boolean }>).map(opt => (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={scope === opt.id}
              className={opt.danger ? 'cal-agenda-scope-btn cal-agenda-scope-btn--danger' : 'cal-agenda-scope-btn'}
              onClick={() => setScope(opt.id)}
            >
              <span>{opt.label}</span>
              {opt.count !== undefined && <span className="cal-agenda-scope-count">{opt.count}</span>}
            </button>
          ))}
        </div>

        <div className="cal-agenda-bar-right">
          {stats.repeats > 0 && (
            <button
              type="button"
              className="cal-agenda-toggle"
              aria-pressed={hideRepeats}
              onClick={() => setHideRepeats(v => !v)}
              title="Hide repeating placeholder items so upcoming tasks and meetings stand out"
            >
              <Repeat size={12} aria-hidden="true" />
              <span>{hideRepeats ? `Repeats hidden (${stats.repeats})` : 'Hide repeats'}</span>
            </button>
          )}
          <span className="cal-agenda-summary">
            {visibleDays.length} {visibleDays.length === 1 ? 'day' : 'days'} · {visibleItemCount} {visibleItemCount === 1 ? 'item' : 'items'}
          </span>
        </div>
      </div>

      {visibleDays.length === 0 ? (
        <div className="cal-agenda-empty-card">
          <div className="cal-agenda-empty-title">No items match this view</div>
          <p className="cal-agenda-empty-sub">Try showing all upcoming days or turning repeating items back on.</p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setScope('all')
              setHideRepeats(false)
            }}
          >
            Show all items
          </button>
        </div>
      ) : (
        <ol className="cal-agenda" aria-label="Agenda">
          {visibleDays.map(({ day, entries, overlaps }) => {
            const dk = dayKey(day)
            const isToday = sameDay(day, today)
            const isTomorrow = sameDay(day, tomorrow)
            const dateObj = new Date(day.year, day.month, day.day)
            const weekday = dateObj.toLocaleDateString(undefined, { weekday: 'short' })
            const monthShort = dateObj.toLocaleDateString(undefined, { month: 'short' })
            const fullDate = longDayLabel(day)
            const deletable = entries.filter(e => e.ref.kind === 'item')

            return (
              <li key={dk} className="cal-agenda-day" data-today={isToday ? 'true' : undefined}>
                <div className="cal-agenda-date-col">
                  <div className="cal-agenda-date-anchor">
                    <span className="cal-agenda-daynum" aria-current={isToday ? 'date' : undefined}>{day.day}</span>
                    <div className="cal-agenda-daymeta">
                      <h3 className="cal-agenda-date">
                        {isToday ? 'Today' : isTomorrow ? 'Tomorrow' : weekday}
                      </h3>
                      <span className="cal-agenda-month">
                        {isToday || isTomorrow ? `${weekday} · ${monthShort}` : `${monthShort} ${day.year}`}
                      </span>
                    </div>
                  </div>
                  <div className="cal-agenda-dayfoot">
                    <span className="cal-agenda-daycount">
                      {entries.length} {entries.length === 1 ? 'item' : 'items'}
                    </span>
                    <div className="cal-agenda-day-actions">
                      {deletable.length >= 2 && actions.deleteEntries && (
                        <button
                          type="button"
                          className="cal-agenda-day-btn cal-agenda-day-btn--danger"
                          title={`Delete all ${deletable.length} items on ${fullDate}`}
                          aria-label={`Delete all ${deletable.length} items on ${fullDate}`}
                          onClick={() => actions.deleteEntries?.(deletable, fullDate)}
                        >
                          <Trash2 size={12} aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        className="cal-agenda-day-btn"
                        title={`Add item on ${fullDate}`}
                        aria-label={`Add item on ${fullDate}`}
                        onClick={e => {
                          const r = e.currentTarget.getBoundingClientRect()
                          actions.add({ day, minutes: null, allDayRow: false }, { x: r.left, y: r.bottom + 4 })
                        }}
                      >
                        <Plus size={12} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="cal-agenda-entries">
                  {entries.map(entry => {
                    const isItem = entry.ref.kind === 'item'
                    const isDone = entry.state === 'done'
                    const isGhost = entry.state === 'ghost' || entry.layer === 'repeats'
                    const isSelected = actions.isSelected?.(entry.id) ?? false
                    const hasOverlap = overlaps.has(entry.id)
                    const priorityInfo = entry.priority && entry.priority > 0 ? PRIORITY_COLORS[entry.priority] : null
                    const accent = entry.colorLabel?.color ?? entry.color ?? (priorityInfo ? priorityInfo.bar : actions.colorOf(entry))
                    const time = formatTimeRange(entry, use24h)
                    const workspace = actions.workspaceLabel(entry)

                    return (
                      <div
                        key={`${entry.id}:${dk}`}
                        className="cal-agenda-card"
                        data-entry-id={entry.id}
                        data-layer={entry.layer}
                        data-state={entry.state ?? undefined}
                        data-ghost={isGhost ? 'true' : undefined}
                        data-selected={isSelected ? 'true' : undefined}
                        style={cssVars({ '--cal-agenda-accent': accent })}
                        role="button"
                        tabIndex={0}
                        aria-label={`${entry.title}, ${time.primary}`}
                        onClick={e => {
                          if (isItem && actions.toggleSelect && (e.ctrlKey || e.metaKey || actions.hasSelection?.())) {
                            actions.toggleSelect(entry)
                            return
                          }
                          actions.open(entry, e.currentTarget)
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            actions.open(entry, e.currentTarget)
                          }
                        }}
                        onContextMenu={e => {
                          if (!actions.contextMenu) return
                          e.preventDefault()
                          actions.contextMenu(entry, { x: e.clientX, y: e.clientY })
                        }}
                      >
                        <div className="cal-agenda-leading">
                          {isItem && entry.layer === 'due' && actions.toggleDone ? (
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={isDone}
                              aria-label={isDone ? `Mark ${entry.title} open` : `Mark ${entry.title} done`}
                              className="cal-chip-check cal-agenda-check"
                              data-checked={isDone ? 'true' : undefined}
                              onClick={e => {
                                e.stopPropagation()
                                actions.toggleDone?.(entry)
                              }}
                            >
                              {isDone && <Check size={10} aria-hidden="true" />}
                            </button>
                          ) : (
                            <span className="cal-agenda-icon" aria-hidden="true">
                              {LAYER_ICONS[entry.layer] ?? <span className="cal-agenda-dot" />}
                            </span>
                          )}
                        </div>

                        <div className="cal-agenda-time" data-allday={entry.allDay ? 'true' : undefined}>
                          <span className="cal-agenda-time-start">{time.primary}</span>
                          {time.secondary && <span className="cal-agenda-time-end">– {time.secondary}</span>}
                        </div>

                        <div className="cal-agenda-main">
                          <div className="cal-agenda-title-row">
                            <span className="cal-agenda-title" data-done={isDone ? 'true' : undefined}>
                              {entry.title}
                            </span>
                            {entry.eventKind === 'ooo' && (
                              <span className="cal-agenda-pill cal-agenda-pill--warn">OOO</span>
                            )}
                            {entry.declinedReason && (
                              <span className="cal-agenda-pill" title={entry.declinedReason}>
                                <Ban size={10} aria-hidden="true" />Declined
                              </span>
                            )}
                            {isGhost && (
                              <span className="cal-agenda-pill cal-agenda-pill--muted">Repeating</span>
                            )}
                            {workspace && (
                              <span className="cal-agenda-pill cal-agenda-pill--muted">{workspace}</span>
                            )}
                          </div>
                          {(entry.location || (entry.guests && entry.guests.length > 0) || (entry.tags && entry.tags.length > 0)) && (
                            <div className="cal-agenda-meta">
                              {entry.location && (
                                <span className="cal-agenda-meta-item">
                                  <MapPin size={11} aria-hidden="true" />
                                  {entry.location}
                                </span>
                              )}
                              {entry.guests && entry.guests.length > 0 && (
                                <span className="cal-agenda-meta-item">
                                  <Users size={11} aria-hidden="true" />
                                  {entry.guests.length} {entry.guests.length === 1 ? 'guest' : 'guests'}
                                </span>
                              )}
                              {entry.tags?.slice(0, 3).map(tag => (
                                <span
                                  key={tag.id}
                                  className="cal-chip-tag"
                                  style={{
                                    backgroundColor: `color-mix(in srgb, ${tag.color} 20%, transparent)`,
                                    color: tag.color,
                                    borderColor: `color-mix(in srgb, ${tag.color} 42%, transparent)`
                                  }}
                                >
                                  {tag.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="cal-agenda-right">
                          {entry.state === 'late' && (
                            <span className="cal-agenda-pill cal-agenda-pill--late">Late</span>
                          )}
                          {hasOverlap && (
                            <span className="cal-agenda-overlap" title="This time overlaps another scheduled item">
                              <AlertTriangle size={10} aria-hidden="true" />
                              Overlaps
                            </span>
                          )}
                          {isItem && (
                            <div className="cal-agenda-quick-actions" onClick={e => e.stopPropagation()}>
                              {entry.movable && actions.reschedule && !isToday && (
                                <button
                                  type="button"
                                  className="cal-agenda-quick-btn"
                                  title="Move to Today"
                                  onClick={() => actions.reschedule?.(entry, 'today')}
                                >
                                  Today
                                </button>
                              )}
                              {entry.movable && actions.reschedule && (
                                <button
                                  type="button"
                                  className="cal-agenda-quick-btn"
                                  title="Move to Tomorrow"
                                  onClick={() => actions.reschedule?.(entry, 'tomorrow')}
                                >
                                  Tomorrow
                                </button>
                              )}
                              {actions.deleteEntries && (
                                <button
                                  type="button"
                                  className="cal-agenda-quick-btn cal-agenda-quick-btn--danger"
                                  title={`Delete ${entry.title}`}
                                  aria-label={`Delete ${entry.title}`}
                                  onClick={() => actions.deleteEntries?.([entry])}
                                >
                                  <Trash2 size={12} aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          )}
                          {isSelected && (
                            <span className="cal-chip-selected-badge" aria-hidden="true" title="Selected">
                              <Check size={10} strokeWidth={3} />
                            </span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
