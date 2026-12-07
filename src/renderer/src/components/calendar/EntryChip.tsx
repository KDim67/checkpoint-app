import React from 'react'
import { Ban, CalendarClock, Check, GitCommitHorizontal, MapPin, NotebookPen, Repeat, Timer, Users } from 'lucide-react'
import { DRAG_TYPE, cssVars, useCalendarActions } from './actions'
import type { Slot } from './layout'
import { sameDay, type CalendarEntry, type Nudge } from '../../../../shared/calendar'
import { DAY_MS, localDayOf } from '../../../../shared/dueDate'
import { getTextColorForBackground } from '../../lib/contrast'
import { PRIORITY_COLORS } from '../../lib/priority'

const ICONS: Partial<Record<CalendarEntry['layer'], React.ReactNode>> = {
  repeats: <Repeat size={11} aria-hidden="true" />,
  renewals: <CalendarClock size={11} aria-hidden="true" />,
  focus: <Timer size={11} aria-hidden="true" />,
  log: <NotebookPen size={11} aria-hidden="true" />,
  commits: <GitCommitHorizontal size={11} aria-hidden="true" />
}

const STATE_WORD: Partial<Record<NonNullable<CalendarEntry['state']>, string>> = {
  late: 'late',
  done: 'done',
  ghost: 'coming up',
  warning: 'warning starts'
}

const NUDGES: Record<string, Nudge> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }

/** a time for a timed entry; tall blocks show start – end when known */
const timeOf = (entry: CalendarEntry, range = false): string | null => {
  if (entry.allDay) return null
  const fmt = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (range && entry.end && entry.end > entry.start) return `${fmt(entry.start)} – ${fmt(entry.end)}`
  return fmt(entry.start)
}

/** where a multi-day entry ends, since a week can cut its bar short */
function untilOf(entry: CalendarEntry): string | null {
  if (entry.allDay) {
    if (entry.days <= 1) return null
    // a whole day is midnight UTC; read in UTC so it names its own date everywhere
    return `until ${new Date(entry.start + (entry.days - 1) * DAY_MS).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}`
  }
  // an end at midnight belongs to the day before
  if (entry.end === null || sameDay(localDayOf(entry.start), localDayOf(entry.end - 1))) return null
  return `until ${new Date(entry.end).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`
}

interface Props {
  entry: CalendarEntry
  /** the week grid lays chips out as blocks of time */
  block?: boolean
  /** short timed block uses single-line horizontal layout so title never clips */
  compact?: boolean
  /** days a bar runs across in its row */
  span?: number
  continuesBefore?: boolean
  continuesAfter?: boolean
  style?: React.CSSProperties
}

/** one entry: its colour, its state in form as well as word, movable by drag or Alt and the arrow keys when its date is the calendar's to change */
export default function EntryChip({ entry, block = false, compact = false, span = 1, continuesBefore = false, continuesAfter = false, style }: Props): React.JSX.Element {
  const actions = useCalendarActions()
  const isSelected = actions.isSelected?.(entry.id) ?? false
  const time = timeOf(entry, block && !compact)
  const workspace = actions.workspaceLabel(entry)
  const state = entry.state ? STATE_WORD[entry.state] : undefined
  const label = [entry.title, time, untilOf(entry), entry.detail, workspace, state].filter(Boolean).join(', ')

  const isFullCover = entry.coverMode === 'full' && Boolean(entry.color)
  const fullCoverStyle: React.CSSProperties = isFullCover && entry.color
    ? {
        background: entry.color,
        borderColor: entry.color,
        color: getTextColorForBackground(entry.color)
      }
    : {}
  const priorityInfo = entry.priority && entry.priority > 0 ? PRIORITY_COLORS[entry.priority] : null
  const isTask = entry.layer === 'due' && entry.ref.kind === 'item' && (entry.eventKind === undefined || entry.eventKind === 'task')
  const isDone = entry.state === 'done'
  const entryKind = entry.eventKind ?? (isTask ? 'task' : entry.layer === 'events' ? 'event' : entry.layer)
  const isColored = Boolean(entry.color) || entry.layer === 'events' || entry.eventKind === 'focus' || entry.eventKind === 'ooo' || (entry.layer !== 'due' && entry.layer !== 'repeats')
  const accentColor = entry.colorLabel?.color ?? entry.color ?? (priorityInfo ? priorityInfo.bar : actions.colorOf(entry))
  const availNote = !entry.allDay && entry.availability ? (entry.availability === 'busy' ? 'Focus / Busy' : 'Free') : null
  const oooNote = entry.eventKind === 'ooo' ? 'Out of Office' : entry.eventKind === 'focus' ? 'Focus Time' : null
  const tooltip = [
    label,
    oooNote,
    entry.declinedReason,
    availNote,
    entry.location,
    entry.movable ? 'Drag to move, or Alt + arrow keys' : entry.locked,
    entry.ref.kind === 'item' ? 'Ctrl/Cmd + click to multi-select' : null
  ].filter(Boolean).join('\n')

  const renderCheck = (): React.ReactNode => {
    if (!(entry.layer === 'due' && entry.ref.kind === 'item') || !actions.toggleDone) return null
    return (
      <span
        role="checkbox"
        aria-checked={isDone}
        aria-label={isDone ? `Mark ${entry.title} open` : `Mark ${entry.title} done`}
        className="cal-chip-check"
        data-checked={isDone ? 'true' : undefined}
        onClick={e => {
          e.stopPropagation()
          e.preventDefault()
          actions.toggleDone?.(entry)
        }}
      >
        {isDone && <Check size={9} aria-hidden="true" />}
      </span>
    )
  }

  const renderTags = (limit: number): React.ReactNode => {
    if (!entry.tags || entry.tags.length === 0) return null
    return (
      <span className="cal-chip-tags" aria-hidden="true">
        {entry.tags.slice(0, limit).map(tag => (
          <span
            key={tag.id}
            className="cal-chip-tag"
            style={{
              backgroundColor: isFullCover ? 'rgba(0,0,0,0.28)' : `color-mix(in srgb, ${tag.color} 22%, transparent)`,
              color: isFullCover ? 'inherit' : tag.color,
              borderColor: isFullCover ? 'rgba(255,255,255,0.25)' : `color-mix(in srgb, ${tag.color} 45%, transparent)`
            }}
          >
            {tag.name}
          </span>
        ))}
      </span>
    )
  }

  return (
    <button
      type="button"
      className={block ? 'cal-chip cal-block' : 'cal-chip'}
      data-entry-id={entry.id}
      data-layer={entry.layer}
      data-kind={entryKind}
      data-priority={entry.priority && entry.priority >= 2 ? 'high' : undefined}
      data-availability={entry.availability}
      data-state={entry.state ?? undefined}
      data-colored={isColored ? 'true' : undefined}
      data-full-cover={isFullCover ? 'true' : undefined}
      data-span={span > 1 ? span : undefined}
      data-compact={block && compact ? 'true' : undefined}
      data-continues-before={continuesBefore ? 'true' : undefined}
      data-continues-after={continuesAfter ? 'true' : undefined}
      data-selected={isSelected ? 'true' : undefined}
      draggable={entry.movable}
      title={tooltip}
      aria-label={label}
      aria-keyshortcuts={entry.movable ? 'Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown' : undefined}
      style={{ ...cssVars({ '--cal-chip-color': accentColor, '--cal-span': String(span) }), ...fullCoverStyle, ...style }}
      onClick={e => {
        e.stopPropagation()
        if (entry.ref.kind === 'item' && actions.toggleSelect && (e.ctrlKey || e.metaKey || actions.hasSelection?.())) {
          actions.toggleSelect(entry)
          return
        }
        actions.open(entry, e.currentTarget)
      }}
      onContextMenu={e => {
        if (!actions.contextMenu) return
        e.preventDefault()
        e.stopPropagation()
        actions.contextMenu(entry, { x: e.clientX, y: e.clientY })
      }}
      onKeyDown={e => {
        const nudge = NUDGES[e.key]
        if (!entry.movable || !nudge || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
        e.preventDefault()
        e.stopPropagation()
        actions.nudge(entry, nudge, block)
      }}
      onDragStart={e => {
        if (!entry.movable) return
        e.dataTransfer.setData(DRAG_TYPE, entry.id)
        e.dataTransfer.effectAllowed = 'move'
        // Render an opaque pill drag ghost so Chromium does not fade out the dragged item
        const ghost = document.createElement('div')
        ghost.textContent = entry.title
        ghost.style.cssText = [
          'position:fixed',
          'top:-9999px',
          'left:-9999px',
          'padding:4px 10px',
          'border-radius:6px',
          'background:var(--color-surface-elevated, #262220)',
          'color:var(--color-text-base, #fff)',
          `border:1.5px solid ${actions.colorOf(entry)}`,
          'border-left-width:4px',
          'font-size:12px',
          'font-weight:600',
          'box-shadow:0 8px 20px rgba(0,0,0,0.45)',
          'pointer-events:none',
          'white-space:nowrap'
        ].join(';')
        document.body.appendChild(ghost)
        e.dataTransfer.setDragImage(ghost, 14, 14)
        requestAnimationFrame(() => ghost.remove())
      }}
    >
      {block && !compact ? (
        <>
          <span className="cal-block-head">
            {renderCheck()}
            {!continuesBefore && ICONS[entry.layer]}
            {priorityInfo && (
              <span
                className="cal-chip-priority"
                aria-hidden="true"
                style={{ backgroundColor: priorityInfo.bar }}
                title={priorityInfo.label}
              />
            )}
            <span className="cal-chip-title">{entry.title}</span>
            {entry.declinedReason && (
              <span className="cal-chip-badge" title={entry.declinedReason}>
                <Ban size={9} aria-hidden="true" style={{ marginRight: '2px', verticalAlign: '-1px' }} />Declined
              </span>
            )}
            {entry.eventKind === 'ooo' && !compact && (
              <span className="cal-chip-badge" style={{ color: 'var(--color-warning)' }}>OOO</span>
            )}
            {time && <span className="cal-chip-time" style={isFullCover ? { color: 'inherit', opacity: 0.85 } : undefined}>{time}</span>}
            {entry.state === 'late' && <span className="cal-chip-badge" style={isFullCover ? { color: 'inherit', opacity: 0.9 } : undefined}>late</span>}
            {isSelected && (
              <span className="cal-chip-selected-badge" aria-hidden="true" title="Selected">
                <Check size={10} strokeWidth={3} />
              </span>
            )}
          </span>
          {(entry.location || (entry.guests && entry.guests.length > 0)) && (
            <span className="cal-chip-submeta" aria-hidden="true">
              {entry.location && <span className="row-4px"><MapPin size={9} />{entry.location}</span>}
              {entry.guests && entry.guests.length > 0 && <span className="row-4px"><Users size={9} />{entry.guests.length}</span>}
            </span>
          )}
          {renderTags(3)}
        </>
      ) : (
        <>
          {renderCheck()}
          {!continuesBefore && ICONS[entry.layer]}
          {priorityInfo && (
            <span
              className="cal-chip-priority"
              aria-hidden="true"
              style={{ backgroundColor: priorityInfo.bar }}
              title={priorityInfo.label}
            />
          )}
          {time && !block && !continuesBefore && <span className="cal-chip-time" style={isFullCover ? { color: 'inherit', opacity: 0.85 } : undefined}>{time}</span>}
          <span className="cal-chip-title">{entry.title}</span>
          {renderTags(2)}
          {block && time && <span className="cal-chip-time" style={isFullCover ? { color: 'inherit', opacity: 0.85 } : undefined}>{time}</span>}
          {entry.state === 'late' && <span className="cal-chip-badge" style={isFullCover ? { color: 'inherit', opacity: 0.9 } : undefined}>late</span>}
          {isSelected && (
            <span className="cal-chip-selected-badge" aria-hidden="true" title="Selected">
              <Check size={10} strokeWidth={3} />
            </span>
          )}
        </>
      )}
    </button>
  )
}

/** a lane in a cell: the entry that starts there, or room kept for a bar passing over */
export function SlotView({ slot }: { slot: Slot }): React.JSX.Element {
  if (slot.kind !== 'start') return <div className="cal-slot" aria-hidden="true" />
  const { entry, span, continuesBefore, continuesAfter } = slot.segment
  return <EntryChip entry={entry} span={span} continuesBefore={continuesBefore} continuesAfter={continuesAfter} />
}
