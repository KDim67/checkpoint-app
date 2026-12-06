import React, { useEffect, useRef, useState } from 'react'
import { ArrowRight, Ban, Calendar, CalendarCheck, CalendarPlus, Check, CheckSquare, Copy, ExternalLink, Kanban, Link2, MapPin, Paperclip, Repeat, Timer, Trash2, Users, X } from 'lucide-react'
import Popover from './Popover'
import EntryChip from './EntryChip'
import { useCalendarActions } from './actions'
import DueDateField from '../ui/DueDateField'
import RemindersField from '../ui/RemindersField'
import {
  formatDuration,
  formatTzAbbrev,
  type CalendarCollection,
  type CalendarEntry,
  type ColorLabel,
  type EventAttachment,
  type EventGuest,
  type EventKind,
  type GuestRsvp
} from '../../../../shared/calendar'
import { DAY_MS, isAllDay } from '../../../../shared/dueDate'
import { WORKSPACE_COLORS } from '../../lib/createWorkspace'

const LAYER_NAME: Record<CalendarEntry['layer'], string> = {
  due: 'Due',
  repeats: 'Repeating task',
  renewals: 'Renewal',
  focus: 'Focus session',
  log: 'Log entry',
  commits: 'Commit',
  events: 'Event'
}

/** in words, the way the entry's own kind of thing is usually said */
function whenOf(entry: CalendarEntry): string {
  const day = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  const time = (ms: number): string => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (entry.allDay) {
    // a whole day is midnight UTC; read in UTC so it names its own date everywhere
    const utc = (ms: number): string => new Date(ms).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    return entry.days > 1 ? `${utc(entry.start)} to ${utc(entry.start + (entry.days - 1) * DAY_MS)}` : utc(entry.start)
  }
  if (entry.end && entry.end > entry.start) {
    const length = entry.layer === 'focus' ? `, ${formatDuration(entry.end - entry.start)}` : ''
    return `${day(entry.start)}, ${time(entry.start)} to ${time(entry.end)}${length}`
  }
  return `${day(entry.start)}, ${time(entry.start)}`
}

export interface EntryDetailsPatch {
  dueAt?: number | null
  timeStr?: string
  allDay?: boolean
  color?: string | null
  notes?: string
  reminderMinutes?: number | null
  reminders?: number[]
  availability?: 'free' | 'busy'
  calendarId?: string
  colorLabel?: ColorLabel | null
  eventKind?: EventKind
  location?: string
  conferencingLink?: string
  attachments?: EventAttachment[]
  guests?: EventGuest[]
  autoDeclineConflicts?: boolean
}

interface Props {
  entry: CalendarEntry
  at: { x: number; y: number }
  calendarName: string | null
  calendars?: CalendarCollection[]
  colorLabels?: ColorLabel[]
  onClose: () => void
  /** for a repeat: its settings live in the Backlog */
  onOpenRepeats?: () => void
  onToggleDone?: (entry: CalendarEntry) => Promise<void>
  onRename?: (entry: CalendarEntry, title: string) => Promise<void>
  onUpdatePriority?: (entry: CalendarEntry, priority: number) => Promise<void>
  onUpdateDetails?: (entry: CalendarEntry, patch: EntryDetailsPatch) => Promise<void>
  onDuplicate?: (entry: CalendarEntry) => Promise<void>
  onReschedule?: (entry: CalendarEntry, preset: 'today' | 'tomorrow' | 'next-week') => Promise<void>
  onOpenSource?: (entry: CalendarEntry) => void
  onStartFocus?: (entry: CalendarEntry) => void
  onDelete?: (entry: CalendarEntry) => Promise<void>
}

export function parseGuestDraft(raw: string): EventGuest {
  const v = raw.trim()
  return v.includes('@') ? { name: v.split('@')[0], email: v, rsvp: 'pending' } : { name: v, rsvp: 'pending' }
}

interface ClassifyProps {
  eventKind: EventKind
  calendarId: string
  colorLabelId: string
  autoDecline: boolean
  location: string
  conferencingLink: string
  calendars: CalendarCollection[]
  colorLabels: ColorLabel[]
  defaultCalendarOption?: string
  disabled?: boolean
  onEventKind: (kind: EventKind) => void
  onCalendar: (id: string) => void
  onColorLabel: (label: ColorLabel | null) => void
  onAutoDecline: (v: boolean) => void
  onLocationChange: (v: string) => void
  onLocationCommit?: () => void
  onConferencingChange: (v: string) => void
  onConferencingCommit?: () => void
  showPlaceInputs?: boolean
}

export function EventClassifyFields({
  eventKind,
  calendarId,
  colorLabelId,
  autoDecline,
  location,
  conferencingLink,
  calendars,
  colorLabels,
  defaultCalendarOption,
  disabled = false,
  onEventKind,
  onCalendar,
  onColorLabel,
  onAutoDecline,
  onLocationChange,
  onLocationCommit,
  onConferencingChange,
  onConferencingCommit,
  showPlaceInputs = true
}: ClassifyProps): React.JSX.Element {
  return (
    <>
      <div className="cal-quick-split">
        <select
          aria-label="Event kind"
          className="cal-input cal-select cal-select-compact"
          value={eventKind}
          disabled={disabled}
          onChange={e => onEventKind(e.target.value as EventKind)}
        >
          <option value="task">Task</option>
          <option value="event">Event / Meeting</option>
          <option value="focus">Focus Time</option>
          <option value="ooo">Out of Office (OOO)</option>
        </select>
        {calendars.length > 0 && (
          <select
            aria-label="Calendar"
            className="cal-input cal-select cal-select-compact"
            value={calendarId}
            disabled={disabled}
            onChange={e => onCalendar(e.target.value)}
          >
            {defaultCalendarOption !== undefined && <option value="">{defaultCalendarOption}</option>}
            {calendars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        {colorLabels.length > 0 && (
          <select
            aria-label="Color label"
            className="cal-input cal-select cal-select-compact"
            value={colorLabelId}
            disabled={disabled}
            onChange={e => onColorLabel(colorLabels.find(l => l.id === e.target.value) ?? null)}
          >
            <option value="">No label</option>
            {colorLabels.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
      </div>

      {(eventKind === 'ooo' || eventKind === 'focus') && (
        <label className="cal-prefs-check" style={{ fontSize: 'var(--text-2xs)' }}>
          <input type="checkbox" checked={autoDecline} onChange={e => onAutoDecline(e.target.checked)} />
          <span>Automatically decline conflicting invitations</span>
        </label>
      )}

      {showPlaceInputs && (
        <div className="cal-quick-split">
          <div className="cal-quick-field">
            <MapPin size={12} aria-hidden="true" className="cal-quick-icon" />
            <input
              className="cal-input cal-input-compact"
              placeholder="Location…"
              aria-label="Location"
              value={location}
              onChange={e => onLocationChange(e.target.value)}
              onBlur={onLocationCommit}
            />
          </div>
          <div className="cal-quick-field">
            <Link2 size={12} aria-hidden="true" className="cal-quick-icon" />
            <input
              className="cal-input cal-input-compact"
              placeholder="Conferencing URL…"
              aria-label="Conferencing link"
              value={conferencingLink}
              onChange={e => onConferencingChange(e.target.value)}
              onBlur={onConferencingCommit}
            />
          </div>
        </div>
      )}
    </>
  )
}

/** in-place calendar detail popover: edit, complete, reschedule, or delete without hijacking the right panel */
export function EntryDetails({
  entry,
  at,
  calendarName,
  calendars = [],
  colorLabels = [],
  onClose,
  onOpenRepeats,
  onToggleDone,
  onRename,
  onUpdatePriority,
  onUpdateDetails,
  onDuplicate,
  onReschedule,
  onOpenSource,
  onStartFocus,
  onDelete
}: Props): React.JSX.Element {
  const [title, setTitle] = useState(entry.title)
  const [notes, setNotes] = useState(entry.notes ?? '')
  const [location, setLocation] = useState(entry.location ?? '')
  const [conferencingLink, setConferencingLink] = useState(entry.conferencingLink ?? '')
  const [guestDraft, setGuestDraft] = useState('')
  const [attachmentDraft, setAttachmentDraft] = useState('')
  const [dueAt, setDueAt] = useState<number | null>(entry.start)
  const [reminders, setReminders] = useState<number[]>(entry.reminders ?? [])
  const [timeStr, setTimeStr] = useState(() => {
    if (entry.allDay) return ''
    const d = new Date(entry.start)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  })
  const [busy, setBusy] = useState(false)
  const isItem = entry.ref.kind === 'item'
  const isDone = entry.state === 'done'
  const tzAbbrev = formatTzAbbrev(undefined, new Date(entry.start))

  const commitRename = async (): Promise<void> => {
    const trimmed = title.trim()
    if (!trimmed || trimmed === entry.title || !onRename) return
    setBusy(true)
    try {
      await onRename(entry, trimmed)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover at={at} label={entry.title} onClose={onClose}>
      <div className="cal-details">
        <div className="cal-popover-kicker">{entry.layer === 'events' && calendarName ? calendarName : LAYER_NAME[entry.layer]}</div>
        {isItem && onRename ? (
          <input
            className="cal-input"
            aria-label="Title"
            value={title}
            disabled={busy}
            onChange={e => setTitle(e.target.value)}
            onBlur={() => void commitRename()}
            onKeyDown={e => { if (e.key === 'Enter') { e.currentTarget.blur() } }}
          />
        ) : (
          <div className="cal-popover-title">{entry.title}</div>
        )}
        <div className="text-sub">{whenOf(entry)} {!entry.allDay && <span className="cal-tz-badge">{tzAbbrev}</span>}</div>
        {entry.declinedReason && (
          <div className="cal-details-declined">
            <Ban size={12} aria-hidden="true" />
            <span>{entry.declinedReason}</span>
          </div>
        )}
        {entry.detail && entry.layer === 'events' && (
          <div className="cal-details-line"><MapPin size={12} aria-hidden="true" />{entry.detail}</div>
        )}
        {entry.detail && entry.layer !== 'events' && <div className="text-sub">{entry.detail}</div>}
        {isItem && onUpdateDetails ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
            <DueDateField
              value={dueAt}
              disabled={busy || !entry.movable}
              onChange={next => {
                setDueAt(next)
                if (next === null || isAllDay(next)) {
                  setTimeStr('')
                } else {
                  const d = new Date(next)
                  setTimeStr(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)
                }
                void onUpdateDetails(entry, { dueAt: next })
              }}
            />

            <div className="row-4px" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                type="time"
                aria-label="Due time"
                className="cal-input"
                style={{ width: 'auto', padding: '3px 6px' }}
                value={timeStr}
                disabled={busy || !entry.movable}
                onChange={e => {
                  setTimeStr(e.target.value)
                  if (e.target.value) void onUpdateDetails(entry, { timeStr: e.target.value, allDay: false })
                }}
              />
              {!entry.allDay && (
                <button
                  type="button"
                  className="renewal-filter"
                  disabled={busy || !entry.movable}
                  onClick={() => { setTimeStr(''); void onUpdateDetails(entry, { allDay: true }) }}
                >
                  All day
                </button>
              )}
              {!entry.allDay && (
                <button
                  type="button"
                  className="renewal-filter"
                  aria-pressed={entry.availability === 'busy'}
                  disabled={busy}
                  onClick={() => void onUpdateDetails(entry, { availability: entry.availability === 'busy' ? 'free' : 'busy' })}
                  title="Toggle Free vs Focus / Busy availability"
                >
                  {entry.availability === 'busy' ? 'Focus / Busy' : 'Free'}
                </button>
              )}
            </div>

            <RemindersField
              reminders={reminders}
              disabled={busy}
              onChange={next => {
                setReminders(next)
                void onUpdateDetails(entry, { reminders: next })
              }}
            />

            <EventClassifyFields
              eventKind={entry.eventKind ?? 'task'}
              calendarId={entry.calendarId ?? ''}
              colorLabelId={entry.colorLabel?.id ?? ''}
              autoDecline={Boolean(entry.autoDeclineConflicts)}
              location={location}
              conferencingLink={conferencingLink}
              calendars={calendars}
              colorLabels={colorLabels}
              defaultCalendarOption="Default calendar"
              disabled={busy}
              onEventKind={k => void onUpdateDetails(entry, { eventKind: k })}
              onCalendar={id => void onUpdateDetails(entry, { calendarId: id || undefined })}
              onColorLabel={lbl => void onUpdateDetails(entry, { colorLabel: lbl, ...(lbl ? { color: lbl.color } : {}) })}
              onAutoDecline={v => void onUpdateDetails(entry, { autoDeclineConflicts: v })}
              onLocationChange={setLocation}
              onLocationCommit={() => { if (location !== (entry.location ?? '')) void onUpdateDetails(entry, { location }) }}
              onConferencingChange={setConferencingLink}
              onConferencingCommit={() => { if (conferencingLink !== (entry.conferencingLink ?? '')) void onUpdateDetails(entry, { conferencingLink }) }}
            />

            <div className="cal-details-guests">
              <div className="cal-quick-field">
                <Users size={12} aria-hidden="true" className="cal-quick-icon" />
                <input
                  className="cal-input cal-input-compact"
                  placeholder="Add guest + Enter…"
                  aria-label="Add guest"
                  value={guestDraft}
                  onChange={e => setGuestDraft(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && guestDraft.trim()) {
                      e.preventDefault()
                      void onUpdateDetails(entry, { guests: [...(entry.guests ?? []), parseGuestDraft(guestDraft)] })
                      setGuestDraft('')
                    }
                  }}
                />
              </div>
              {(entry.guests ?? []).map((g, idx) => (
                <div key={idx} className="cal-guest-row">
                  <span className="cal-guest-name">{g.name}{g.email ? ` (${g.email})` : ''}</span>
                  <select
                    aria-label={`RSVP for ${g.name}`}
                    className="cal-input cal-select cal-select-compact"
                    style={{ width: 'auto' }}
                    value={g.rsvp}
                    onChange={e => {
                      const next = (entry.guests ?? []).map((item, i) => (i === idx ? { ...item, rsvp: e.target.value as GuestRsvp } : item))
                      void onUpdateDetails(entry, { guests: next })
                    }}
                  >
                    <option value="yes">Yes</option>
                    <option value="maybe">Maybe</option>
                    <option value="no">No</option>
                    <option value="pending">Pending</option>
                  </select>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label={`Remove ${g.name}`}
                    onClick={() => void onUpdateDetails(entry, { guests: (entry.guests ?? []).filter((_, i) => i !== idx) })}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            <div className="cal-details-attachments">
              <div className="cal-quick-field">
                <Paperclip size={12} aria-hidden="true" className="cal-quick-icon" />
                <input
                  className="cal-input cal-input-compact"
                  placeholder="Add attachment + Enter…"
                  aria-label="Add attachment"
                  value={attachmentDraft}
                  onChange={e => setAttachmentDraft(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && attachmentDraft.trim()) {
                      e.preventDefault()
                      void onUpdateDetails(entry, { attachments: [...(entry.attachments ?? []), { name: attachmentDraft.trim() }] })
                      setAttachmentDraft('')
                    }
                  }}
                />
              </div>
              {(entry.attachments ?? []).length > 0 && (
                <div className="row-4px" style={{ flexWrap: 'wrap' }}>
                  {(entry.attachments ?? []).map((a, idx) => (
                    <span key={idx} className="cal-extra-date-chip">
                      <span>{a.name}</span>
                      <button
                        type="button"
                        aria-label={`Remove attachment ${a.name}`}
                        onClick={() => void onUpdateDetails(entry, { attachments: (entry.attachments ?? []).filter((_, i) => i !== idx) })}
                      >
                        <X size={10} aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="row-4px" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <div className="row-4px" role="radiogroup" aria-label="Color">
                {WORKSPACE_COLORS.map(c => (
                  <button
                    key={c}
                    type="button"
                    role="radio"
                    aria-checked={entry.color === c}
                    aria-label={`Color ${c}`}
                    className="cal-swatch cal-swatch-pick"
                    style={{ '--cal-chip-color': c } as React.CSSProperties}
                    onClick={() => void onUpdateDetails(entry, { color: c })}
                  />
                ))}
              </div>
              {onUpdatePriority && (
                <select
                  aria-label="Priority"
                  className="cal-input cal-select"
                  style={{ width: 'auto' }}
                  defaultValue=""
                  disabled={busy}
                  onChange={e => {
                    if (e.target.value === '') return
                    setBusy(true)
                    void onUpdatePriority(entry, Number(e.target.value)).finally(() => setBusy(false))
                  }}
                >
                  <option value="" disabled>Priority…</option>
                  <option value="0">None</option>
                  <option value="1">Low</option>
                  <option value="2">Medium</option>
                  <option value="3">High</option>
                </select>
              )}
            </div>

            <textarea
              className="cal-input"
              rows={2}
              placeholder="Notes…"
              aria-label="Notes"
              value={notes}
              disabled={busy}
              onChange={e => setNotes(e.target.value)}
              onBlur={() => {
                if (notes !== (entry.notes ?? '')) void onUpdateDetails(entry, { notes })
              }}
            />
          </div>
        ) : (
          entry.notes && <p className="cal-details-notes">{entry.notes}</p>
        )}

        {isItem && entry.movable && onReschedule && (
          <div className="row-4px" style={{ alignItems: 'center', marginTop: '6px' }}>
            <span className="text-sub" style={{ fontSize: 'var(--text-2xs)', marginRight: '2px' }}>Move:</span>
            <button type="button" className="renewal-filter" disabled={busy} onClick={() => { setBusy(true); void onReschedule(entry, 'today').finally(() => { setBusy(false); onClose() }) }}>
              Today
            </button>
            <button type="button" className="renewal-filter" disabled={busy} onClick={() => { setBusy(true); void onReschedule(entry, 'tomorrow').finally(() => { setBusy(false); onClose() }) }}>
              Tomorrow
            </button>
            <button type="button" className="renewal-filter" disabled={busy} onClick={() => { setBusy(true); void onReschedule(entry, 'next-week').finally(() => { setBusy(false); onClose() }) }}>
              +1 week
            </button>
          </div>
        )}

        <div className="cal-popover-actions" style={{ flexWrap: 'wrap' }}>
          {isItem && onToggleDone && (
            <button
              type="button"
              className={isDone ? 'btn-secondary' : 'btn-primary'}
              disabled={busy}
              onClick={() => { setBusy(true); void onToggleDone(entry).finally(() => { setBusy(false); onClose() }) }}
            >
              <span className="row-4px"><Check size={13} aria-hidden="true" />{isDone ? 'Reopen' : 'Mark done'}</span>
            </button>
          )}
          {isItem && onStartFocus && entry.eventKind === 'focus' && !isDone && (
            <button
              type="button"
              className="btn-secondary"
              disabled={busy}
              onClick={() => { onStartFocus(entry); onClose() }}
            >
              <span className="row-4px"><Timer size={13} aria-hidden="true" />Start Focus</span>
            </button>
          )}
          {onOpenSource && isItem && (
            <button type="button" className="btn-secondary" onClick={() => { onOpenSource(entry); onClose() }}>
              <span className="row-4px"><ExternalLink size={12} aria-hidden="true" />Open</span>
            </button>
          )}
          {onOpenRepeats && (
            <button type="button" className="btn-secondary" onClick={onOpenRepeats}>Open repeating tasks</button>
          )}
          {isItem && onDuplicate && (
            <button
              type="button"
              className="btn-ghost"
              aria-label="Duplicate"
              title="Duplicate"
              disabled={busy}
              onClick={() => { setBusy(true); void onDuplicate(entry).finally(() => { setBusy(false); onClose() }) }}
            >
              <Copy size={13} aria-hidden="true" />
            </button>
          )}
          {isItem && onDelete && (
            <button
              type="button"
              className="btn-ghost"
              aria-label="Delete"
              title="Delete"
              disabled={busy}
              onClick={() => { setBusy(true); void onDelete(entry).finally(() => { setBusy(false); onClose() }) }}
            >
              <Trash2 size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </Popover>
  )
}

interface ContextMenuProps {
  entry: CalendarEntry
  at: { x: number; y: number }
  onClose: () => void
  onOpenDetails: () => void
  onToggleDone?: (entry: CalendarEntry) => Promise<void>
  onReschedule?: (entry: CalendarEntry, preset: 'today' | 'tomorrow' | 'next-week') => Promise<void>
  onConvertType?: (entry: CalendarEntry, targetType: 'task' | 'card') => Promise<void>
  onCreateFromEvent?: (entry: CalendarEntry, targetType: 'task' | 'card') => Promise<void>
  onDuplicate?: (entry: CalendarEntry) => Promise<void>
  onOpenSource?: (entry: CalendarEntry) => void
  onOpenRepeats?: () => void
  onDelete?: (entry: CalendarEntry) => Promise<void>
}

export function EntryContextMenu({
  entry,
  at,
  onClose,
  onOpenDetails,
  onToggleDone,
  onReschedule,
  onConvertType,
  onCreateFromEvent,
  onDuplicate,
  onOpenSource,
  onOpenRepeats,
  onDelete
}: ContextMenuProps): React.JSX.Element {
  const menuRef = useRef<HTMLDivElement>(null)
  const isItem = entry.ref.kind === 'item'
  const isCard = isItem && entry.detail !== 'Task'
  const isDone = entry.state === 'done'
  const hasReschedule = isItem && entry.movable && Boolean(onReschedule)
  const hasSecondary = Boolean(
    (isItem && onConvertType)
    || (!isItem && entry.layer === 'events' && onCreateFromEvent)
    || (isItem && onDuplicate)
    || (isItem && onOpenSource)
    || onOpenRepeats
  )
  const hasDelete = isItem && Boolean(onDelete)

  useEffect(() => {
    const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]')
    first?.focus()
  }, [])

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])
    if (items.length === 0) return
    const idx = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      items[(idx + 1 + items.length) % items.length]?.focus()
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      items[(idx - 1 + items.length) % items.length]?.focus()
    } else if (e.key === 'Home') {
      e.preventDefault()
      items[0]?.focus()
    } else if (e.key === 'End') {
      e.preventDefault()
      items[items.length - 1]?.focus()
    }
  }

  return (
    <Popover at={at} label={`Actions for ${entry.title}`} className="cal-context-popover" onClose={onClose}>
      <div ref={menuRef} className="cal-context-menu" role="menu" aria-label={`Actions for ${entry.title}`} onKeyDown={onMenuKeyDown}>
        {isItem && onToggleDone && (
          <button type="button" role="menuitem" className="cal-menu-item" onClick={() => { void onToggleDone(entry); onClose() }}>
            <span className="cal-menu-icon" aria-hidden="true"><Check size={14} /></span>
            <span className="cal-menu-label">{isDone ? 'Mark open' : 'Mark done'}</span>
          </button>
        )}
        <button type="button" role="menuitem" className="cal-menu-item" onClick={onOpenDetails}>
          <span className="cal-menu-icon" aria-hidden="true"><Calendar size={14} /></span>
          <span className="cal-menu-label">Details</span>
        </button>

        {hasReschedule && (
          <>
            <div className="cal-menu-divider" role="separator" />
            <button type="button" role="menuitem" className="cal-menu-item" onClick={() => { void onReschedule?.(entry, 'today'); onClose() }}>
              <span className="cal-menu-icon" aria-hidden="true"><CalendarCheck size={14} /></span>
              <span className="cal-menu-label">Move to Today</span>
            </button>
            <button type="button" role="menuitem" className="cal-menu-item" onClick={() => { void onReschedule?.(entry, 'tomorrow'); onClose() }}>
              <span className="cal-menu-icon" aria-hidden="true"><ArrowRight size={14} /></span>
              <span className="cal-menu-label">Move to Tomorrow</span>
            </button>
            <button type="button" role="menuitem" className="cal-menu-item" onClick={() => { void onReschedule?.(entry, 'next-week'); onClose() }}>
              <span className="cal-menu-icon" aria-hidden="true"><CalendarPlus size={14} /></span>
              <span className="cal-menu-label">Move +1 week</span>
            </button>
          </>
        )}

        {hasSecondary && <div className="cal-menu-divider" role="separator" />}
        {isItem && onConvertType && (
          <button
            type="button"
            role="menuitem"
            className="cal-menu-item"
            onClick={() => { void onConvertType(entry, isCard ? 'task' : 'card'); onClose() }}
          >
            <span className="cal-menu-icon" aria-hidden="true">{isCard ? <CheckSquare size={14} /> : <Kanban size={14} />}</span>
            <span className="cal-menu-label">{isCard ? 'Make a task' : 'Make a card'}</span>
          </button>
        )}
        {!isItem && entry.layer === 'events' && onCreateFromEvent && (
          <>
            <button type="button" role="menuitem" className="cal-menu-item" onClick={() => { void onCreateFromEvent(entry, 'task'); onClose() }}>
              <span className="cal-menu-icon" aria-hidden="true"><CheckSquare size={14} /></span>
              <span className="cal-menu-label">Make a task</span>
            </button>
            <button type="button" role="menuitem" className="cal-menu-item" onClick={() => { void onCreateFromEvent(entry, 'card'); onClose() }}>
              <span className="cal-menu-icon" aria-hidden="true"><Kanban size={14} /></span>
              <span className="cal-menu-label">Make a card</span>
            </button>
          </>
        )}
        {isItem && onDuplicate && (
          <button type="button" role="menuitem" className="cal-menu-item" onClick={() => { void onDuplicate(entry); onClose() }}>
            <span className="cal-menu-icon" aria-hidden="true"><Copy size={14} /></span>
            <span className="cal-menu-label">Duplicate</span>
          </button>
        )}
        {isItem && onOpenSource && (
          <button type="button" role="menuitem" className="cal-menu-item" onClick={() => { onOpenSource(entry); onClose() }}>
            <span className="cal-menu-icon" aria-hidden="true"><ExternalLink size={14} /></span>
            <span className="cal-menu-label">Open in board / backlog</span>
          </button>
        )}
        {onOpenRepeats && (
          <button type="button" role="menuitem" className="cal-menu-item" onClick={() => { onOpenRepeats(); onClose() }}>
            <span className="cal-menu-icon" aria-hidden="true"><Repeat size={14} /></span>
            <span className="cal-menu-label">Edit repeating rule</span>
          </button>
        )}

        {hasDelete && (
          <>
            <div className="cal-menu-divider" role="separator" />
            <button type="button" role="menuitem" className="cal-menu-item cal-menu-item--danger" onClick={() => { void onDelete?.(entry); onClose() }}>
              <span className="cal-menu-icon" aria-hidden="true"><Trash2 size={14} /></span>
              <span className="cal-menu-label">Delete</span>
              <kbd className="cal-menu-kbd">Del</kbd>
            </button>
          </>
        )}
      </div>
    </Popover>
  )
}

/** a whole day's list, for a cell that couldn't show everything */
export function DayList({ title, entries, at, onClose }: { title: string; entries: CalendarEntry[]; at: { x: number; y: number }; onClose: () => void }): React.JSX.Element {
  const actions = useCalendarActions()
  const deletable = entries.filter(e => e.ref.kind === 'item')
  return (
    <Popover at={at} label={title} onClose={onClose}>
      <div className="cal-day-list">
        <div className="cal-day-list-head">
          <div className="cal-popover-title">{title}</div>
          {deletable.length >= 2 && actions.deleteEntries && (
            <button
              type="button"
              className="cal-day-clear-btn"
              onClick={() => {
                actions.deleteEntries?.(deletable, title)
                onClose()
              }}
            >
              <Trash2 size={12} aria-hidden="true" />
              Delete all ({deletable.length})
            </button>
          )}
        </div>
        <div className="cal-list-scroll">
          {entries.map(entry => <EntryChip key={entry.id} entry={entry} />)}
        </div>
      </div>
    </Popover>
  )
}

/** overdue tasks popover pinned to Today: complete or reschedule without hunting backward */
export function PendingTasksPopover({ entries, at, onClose }: { entries: CalendarEntry[]; at: { x: number; y: number }; onClose: () => void }): React.JSX.Element {
  const actions = useCalendarActions()
  return (
    <Popover at={at} label={`Pending tasks (${entries.length})`} onClose={onClose}>
      <div className="cal-day-list">
        <div className="cal-popover-title">Pending tasks ({entries.length})</div>
        <div className="cal-list-scroll">
          {entries.map(entry => {
            const isDone = entry.state === 'done'
            const whenLabel = entry.allDay
              ? new Date(entry.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })
              : new Date(entry.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
            return (
              <div key={entry.id} className="cal-pending-row">
                {entry.ref.kind === 'item' && actions.toggleDone && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isDone}
                    aria-label={`Complete ${entry.title}`}
                    className="cal-chip-check"
                    data-checked={isDone ? 'true' : undefined}
                    onClick={() => actions.toggleDone?.(entry)}
                  >
                    {isDone && <Check size={9} aria-hidden="true" />}
                  </button>
                )}
                <button
                  type="button"
                  className="cal-pending-main"
                  onClick={e => { actions.open(entry, e.currentTarget); onClose() }}
                >
                  <span className="cal-pending-title" data-done={isDone ? 'true' : undefined}>{entry.title}</span>
                  <span className="cal-pending-due">{whenLabel}</span>
                </button>
                {entry.movable && actions.reschedule && (
                  <div className="cal-pending-actions">
                    <button type="button" className="cal-mini-pill" onClick={() => actions.reschedule?.(entry, 'today')}>Today</button>
                    <button type="button" className="cal-mini-pill" onClick={() => actions.reschedule?.(entry, 'tomorrow')}>Tomorrow</button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </Popover>
  )
}
