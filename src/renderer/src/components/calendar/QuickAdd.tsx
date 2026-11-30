import React, { useMemo, useState } from 'react'
import { Bell, CalendarDays, CalendarPlus, CalendarRange, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock, Folder, MapPin, Paperclip, Repeat, Users, X } from 'lucide-react'
import Popover from './Popover'
import { EventClassifyFields, parseGuestDraft } from './EntryDetails'
import { WORKSPACE_COLORS, type WorkspaceEntry } from '../../lib/createWorkspace'
import {
  applySpeedyDuration,
  dayKey,
  formatTzAbbrev,
  monthGrid,
  sameDay,
  type CalendarCollection,
  type ColorLabel,
  type EventAttachment,
  type EventGuest,
  type EventKind,
  type SpeedyMeetingsConfig
} from '../../../../shared/calendar'
import { isAllDay, localDayOf, type CalendarDay } from '../../../../shared/dueDate'
import { parseNaturalDate } from '../../../../shared/naturalDate'
import type { RecurrenceRule } from '../../../../shared/recurrence'

export interface QuickAddSubmit {
  title: string
  type: 'task' | 'card'
  context: string
  dueOverride?: number
  extraDays?: number
  extraDates?: number[]
  durationMinutes?: number
  color?: string
  notes?: string
  reminderMinutes?: number
  calendarId?: string
  colorLabel?: ColorLabel | null
  eventKind?: EventKind
  location?: string
  conferencingLink?: string
  attachments?: EventAttachment[]
  guests?: EventGuest[]
  autoDeclineConflicts?: boolean
  repeat?: Omit<RecurrenceRule, 'startAt'> & { startAt?: number }
}

interface Props {
  at: { x: number; y: number }
  /** said back so it's clear what day and time the new one gets */
  when: string
  baseDue: number
  initialTime?: string
  initialDuration?: number
  expandMore?: boolean
  workspaces: WorkspaceEntry[]
  /** offered only while every workspace is on screen; otherwise it is the current one */
  pickWorkspace: boolean
  defaultWorkspace: string
  calendars?: CalendarCollection[]
  colorLabels?: ColorLabel[]
  speedyConfig?: SpeedyMeetingsConfig
  onAdd: (input: QuickAddSubmit) => Promise<boolean>
  onClose: () => void
}

const BASE_DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240]
const MINI_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

function formatDurationOption(mins: number): string {
  if (mins < 60) return `${mins}m`
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

/** progressive-disclosure Quick Add: 1-line title + Enter by default, optional time, multi-day, rich event & repeat options */
export default function QuickAdd({
  at,
  when,
  baseDue,
  initialTime = '',
  initialDuration,
  expandMore = false,
  workspaces,
  pickWorkspace,
  defaultWorkspace,
  calendars = [],
  colorLabels = [],
  speedyConfig,
  onAdd,
  onClose
}: Props): React.JSX.Element {
  const [title, setTitle] = useState('')
  const [context, setContext] = useState(defaultWorkspace)
  const [showMore, setShowMore] = useState(Boolean(expandMore))
  const [allDayMode, setAllDayMode] = useState(!initialTime)
  const [timeStr, setTimeStr] = useState(initialTime)
  const [durationMinutes, setDurationMinutes] = useState(() => {
    const base = initialDuration && initialDuration > 0 ? initialDuration : 30
    return speedyConfig?.enabled ? applySpeedyDuration(base, speedyConfig) : base
  })
  const durationOptions = useMemo(() => {
    const set = new Set(BASE_DURATIONS)
    if (initialDuration && initialDuration > 0) set.add(initialDuration)
    if (durationMinutes > 0) set.add(durationMinutes)
    return [...set].sort((a, b) => a - b)
  }, [initialDuration, durationMinutes])
  const [eventKind, setEventKind] = useState<EventKind>('task')
  const [autoDeclineConflicts, setAutoDeclineConflicts] = useState(true)
  const [calendarId, setCalendarId] = useState(calendars[0]?.id ?? 'personal')
  const [colorLabelId, setColorLabelId] = useState('')
  const [location, setLocation] = useState('')
  const [conferencingLink, setConferencingLink] = useState('')
  const [guestDraft, setGuestDraft] = useState('')
  const [guests, setGuests] = useState<EventGuest[]>([])
  const [attachmentDraft, setAttachmentDraft] = useState('')
  const [attachments, setAttachments] = useState<EventAttachment[]>([])
  const [showRich, setShowRich] = useState(false)
  const [extraDays, setExtraDays] = useState(0)
  const [extraDatesOpen, setExtraDatesOpen] = useState(false)
  const [extraMonth, setExtraMonth] = useState<{ year: number; month: number }>(() => {
    const d = localDayOf(Date.now())
    return { year: d.year, month: d.month }
  })
  const [extraDates, setExtraDates] = useState<number[]>([])
  const [color, setColor] = useState<string>('')
  const [notes, setNotes] = useState('')
  const [reminderMinutes, setReminderMinutes] = useState<number>(-1)
  const [repeatFreq, setRepeatFreq] = useState<'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'yearly'>('none')
  const [repeatInterval, setRepeatInterval] = useState(1)
  const [repeatWeekdays, setRepeatWeekdays] = useState<number[]>([])
  const [monthlyMode, setMonthlyMode] = useState<'date' | 'nthWeekday'>('date')
  const [nthWeek, setNthWeek] = useState<number>(() => Math.min(4, Math.ceil(new Date(baseDue).getDate() / 7)))
  const [nthWeekday, setNthWeekday] = useState<number>(() => new Date(baseDue).getDay())
  const [repeatEndMode, setRepeatEndMode] = useState<'never' | 'until' | 'count'>('never')
  const [repeatUntilStr, setRepeatUntilStr] = useState('')
  const [repeatCount, setRepeatCount] = useState(5)
  const [busy, setBusy] = useState(false)
  const tzAbbrev = useMemo(() => formatTzAbbrev(undefined, new Date(baseDue)), [baseDue])

  const today = localDayOf(Date.now())
  const extraMonthDays = useMemo(() => monthGrid(extraMonth.year, extraMonth.month, 0), [extraMonth.year, extraMonth.month])
  const extraMonthTitle = useMemo(
    () => new Date(extraMonth.year, extraMonth.month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    [extraMonth.year, extraMonth.month]
  )
  const toggleExtraDay = (d: CalendarDay): void => {
    const utc = Date.UTC(d.year, d.month, d.day)
    setExtraDates(prev => (prev.includes(utc) ? prev.filter(x => x !== utc) : [...prev, utc].sort((a, b) => a - b)))
  }

  const parsedNatural = useMemo(() => parseNaturalDate(title), [title])

  const submit = async (): Promise<void> => {
    const finalTitle = parsedNatural.dueAt && !timeStr ? (parsedNatural.cleanedText || title.trim()) : title.trim()
    if (!finalTitle || busy) return

    let dueOverride: number | undefined = parsedNatural.dueAt ?? undefined
    if (!allDayMode && timeStr) {
      const [hh, mm] = timeStr.split(':').map(Number)
      if (Number.isFinite(hh) && Number.isFinite(mm)) {
        const base = new Date(baseDue)
        const d = isAllDay(baseDue)
          ? new Date(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), hh, mm, 0, 0)
          : new Date(base.getFullYear(), base.getMonth(), base.getDate(), hh, mm, 0, 0)
        dueOverride = d.getTime()
      }
    }

    const effectiveStart = dueOverride ?? baseDue
    let untilAt: number | null = null
    if (repeatEndMode === 'until' && repeatUntilStr) {
      const [yy, mm, dd] = repeatUntilStr.split('-').map(Number)
      if (yy && mm && dd) untilAt = new Date(yy, mm - 1, dd, 23, 59, 59, 999).getTime()
    }
    const countVal = repeatEndMode === 'count' ? Math.max(1, repeatCount) : null
    let repeat: QuickAddSubmit['repeat'] | undefined
    if (repeatFreq === 'weekdays') {
      repeat = { freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5], startAt: effectiveStart, untilAt, count: countVal }
    } else if (repeatFreq !== 'none') {
      repeat = {
        freq: repeatFreq,
        interval: Math.max(1, repeatInterval),
        byWeekday: repeatFreq === 'weekly' ? repeatWeekdays : [],
        startAt: effectiveStart,
        untilAt,
        ...(repeatFreq === 'monthly' && monthlyMode === 'nthWeekday' ? { monthlyMode, nthWeek, nthWeekday } : {}),
        ...(countVal !== null ? { count: countVal } : {})
      }
    }

    const pickedLabel = colorLabels.find(l => l.id === colorLabelId) ?? null
    const effectiveDur = !allDayMode && timeStr ? applySpeedyDuration(durationMinutes, speedyConfig) : undefined

    setBusy(true)
    try {
      if (await onAdd({
        title: finalTitle,
        type: 'task',
        context,
        dueOverride,
        extraDays: extraDays > 0 ? extraDays : undefined,
        extraDates: extraDates.length > 0 ? extraDates : undefined,
        durationMinutes: effectiveDur,
        color: pickedLabel?.color || color || undefined,
        notes: notes.trim() || undefined,
        reminderMinutes: reminderMinutes >= 0 ? reminderMinutes : undefined,
        ...(calendars.length > 0 && showMore ? { calendarId } : {}),
        ...(pickedLabel ? { colorLabel: pickedLabel } : {}),
        ...(eventKind !== 'task' ? { eventKind } : {}),
        ...(location.trim() ? { location: location.trim() } : {}),
        ...(conferencingLink.trim() ? { conferencingLink: conferencingLink.trim() } : {}),
        ...(attachments.length > 0 ? { attachments } : {}),
        ...(guests.length > 0 ? { guests } : {}),
        ...(eventKind === 'ooo' || eventKind === 'focus' ? { autoDeclineConflicts } : {}),
        ...(repeat ? { repeat } : {})
      })) {
        onClose()
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Popover at={at} label="Add to the calendar" className="cal-popover-noscroll" onClose={onClose}>
      <form className="cal-quick-add" onSubmit={e => { e.preventDefault(); void submit() }}>
        <div className="cal-popover-title">{when}</div>
        <input
          className="cal-input"
          autoFocus
          placeholder="What's due? (e.g. Call Alex tomorrow 3pm)"
          aria-label="Title"
          value={title}
          onChange={e => setTitle(e.target.value)}
        />
        {parsedNatural.matched && !timeStr && (
          <div className="text-sub" style={{ fontSize: 'var(--text-2xs)' }}>
            Detected: <strong>{parsedNatural.matched}</strong>
          </div>
        )}
        {pickWorkspace && !showMore && (
          <div className="cal-quick-field">
            <Folder size={13} aria-hidden="true" className="cal-quick-icon" />
            <select className="cal-input cal-select cal-select-compact" style={{ width: 'auto' }} aria-label="Workspace" value={context} onChange={e => setContext(e.target.value)}>
              {workspaces.map(w => <option key={w.slug} value={w.slug}>{w.name}</option>)}
            </select>
          </div>
        )}

        {showMore && (
          <div className="cal-quick-more">
            <div className="cal-quick-schedule">
              <button
                type="button"
                className="cal-toggle-chip"
                aria-pressed={allDayMode}
                onClick={() => setAllDayMode(v => {
                  if (v && !timeStr) setTimeStr('09:00')
                  return !v
                })}
              >
                <Clock size={12} aria-hidden="true" />
                <span>All day</span>
              </button>
              {!allDayMode && (
                <>
                  <input
                    id="cal-qa-time"
                    type="time"
                    aria-label="Time"
                    className="cal-input cal-select-compact cal-datetime-input"
                    value={timeStr}
                    onChange={e => setTimeStr(e.target.value)}
                  />
                  <select
                    aria-label="Duration"
                    className="cal-input cal-select cal-select-compact"
                    style={pickWorkspace ? { flex: '1 1 auto' } : undefined}
                    value={durationMinutes}
                    onChange={e => {
                      const raw = Number(e.target.value)
                      setDurationMinutes(speedyConfig?.enabled ? applySpeedyDuration(raw, speedyConfig) : raw)
                    }}
                  >
                    {durationOptions.map(m => (
                      <option key={m} value={m}>
                        {formatDurationOption(m)}{speedyConfig?.enabled && (m === 30 || m === 60) ? ` (→${applySpeedyDuration(m, speedyConfig)}m)` : ''}
                      </option>
                    ))}
                  </select>
                  <span className="cal-tz-badge" title="Current local time zone">{tzAbbrev}</span>
                </>
              )}
              {!pickWorkspace && (
                <select
                  id="cal-qa-days"
                  aria-label="Span"
                  className="cal-input cal-select cal-select-compact"
                  style={{ marginLeft: 'auto' }}
                  value={extraDays}
                  onChange={e => setExtraDays(Number(e.target.value))}
                >
                  <option value={0}>Single day</option>
                  <option value={1}>2 days</option>
                  <option value={2}>3 days</option>
                  <option value={4}>5 days</option>
                </select>
              )}
            </div>

            <div className="cal-quick-split">
              <div className="cal-quick-field">
                <Repeat size={13} aria-hidden="true" className="cal-quick-icon" />
                <select
                  id="cal-qa-repeat"
                  aria-label="Repeat"
                  className="cal-input cal-select cal-select-compact cal-select-fluid"
                  value={repeatFreq}
                  onChange={e => setRepeatFreq(e.target.value as typeof repeatFreq)}
                >
                  <option value="none">Does not repeat</option>
                  <option value="daily">Daily</option>
                  <option value="weekdays">Weekdays</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
              <div className="cal-quick-field">
                <Bell size={13} aria-hidden="true" className="cal-quick-icon" />
                <select
                  aria-label="Reminder"
                  className="cal-input cal-select cal-select-compact cal-select-fluid"
                  value={reminderMinutes}
                  onChange={e => setReminderMinutes(Number(e.target.value))}
                >
                  <option value={-1}>Default alert</option>
                  <option value={0}>At time</option>
                  <option value={5}>5m before</option>
                  <option value={15}>15m before</option>
                  <option value={30}>30m before</option>
                  <option value={60}>1h before</option>
                  <option value={1440}>1d before</option>
                </select>
              </div>
            </div>

            {pickWorkspace && (
              <div className="cal-quick-split">
                <div className="cal-quick-field">
                  <Folder size={13} aria-hidden="true" className="cal-quick-icon" />
                  <select className="cal-input cal-select cal-select-compact cal-select-fluid" aria-label="Workspace" value={context} onChange={e => setContext(e.target.value)}>
                    {workspaces.map(w => <option key={w.slug} value={w.slug}>{w.name}</option>)}
                  </select>
                </div>
                <div className="cal-quick-field">
                  <CalendarRange size={13} aria-hidden="true" className="cal-quick-icon" />
                  <select
                    id="cal-qa-days"
                    aria-label="Span"
                    className="cal-input cal-select cal-select-compact cal-select-fluid"
                    value={extraDays}
                    onChange={e => setExtraDays(Number(e.target.value))}
                  >
                    <option value={0}>Single day</option>
                    <option value={1}>2 days</option>
                    <option value={2}>3 days</option>
                    <option value={4}>5 days</option>
                  </select>
                </div>
              </div>
            )}

            <div className="cal-quick-field" style={{ flexWrap: 'wrap' }}>
              <button
                type="button"
                className="cal-toggle-chip"
                aria-pressed={extraDatesOpen}
                onClick={() => setExtraDatesOpen(v => !v)}
              >
                <CalendarPlus size={12} aria-hidden="true" />
                <span>Extra dates</span>
              </button>
              {extraDates.length === 0 ? (
                <span className="cal-quick-hint">Pick additional days</span>
              ) : (
                <div className="cal-quick-inline">
                  {extraDates.map(utc => (
                    <button
                      key={utc}
                      type="button"
                      className="cal-extra-date-chip"
                      title="Remove date"
                      onClick={() => setExtraDates(prev => prev.filter(d => d !== utc))}
                    >
                      <CalendarDays size={10} aria-hidden="true" />
                      <span>{new Date(utc).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}</span>
                      <X size={10} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {extraDatesOpen && (
              <div className="cal-quick-extrapicker cal-mini">
                <div className="cal-mini-head">
                  <span className="cal-mini-title">{extraMonthTitle}</span>
                  <div className="row-4px">
                    <button
                      type="button"
                      className="btn-ghost cal-mini-nav"
                      aria-label="Previous month"
                      onClick={() => {
                        const d = new Date(extraMonth.year, extraMonth.month - 1, 1)
                        setExtraMonth({ year: d.getFullYear(), month: d.getMonth() })
                      }}
                    >
                      <ChevronLeft size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="btn-ghost cal-mini-nav"
                      aria-label="Next month"
                      onClick={() => {
                        const d = new Date(extraMonth.year, extraMonth.month + 1, 1)
                        setExtraMonth({ year: d.getFullYear(), month: d.getMonth() })
                      }}
                    >
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="cal-mini-grid" aria-label={extraMonthTitle}>
                  {MINI_WEEKDAYS.map(w => (
                    <div key={w} className="cal-mini-wd" aria-hidden="true">{w}</div>
                  ))}
                  {extraMonthDays.map(d => {
                    const utc = Date.UTC(d.year, d.month, d.day)
                    const isPicked = extraDates.includes(utc)
                    const isToday = sameDay(d, today)
                    const outside = d.month !== extraMonth.month
                    return (
                      <button
                        key={dayKey(d)}
                        type="button"
                        className="cal-mini-day"
                        data-today={isToday ? 'true' : undefined}
                        data-selected={isPicked ? 'true' : undefined}
                        data-outside={outside ? 'true' : undefined}
                        onClick={() => toggleExtraDay(d)}
                      >
                        {d.day}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="cal-quick-color-row" role="radiogroup" aria-label="Color">
              <span className="cal-quick-label">Color</span>
              <button
                type="button"
                role="radio"
                aria-checked={!color}
                aria-label="No color"
                className="cal-swatch cal-swatch-pick cal-swatch-none"
                onClick={() => setColor('')}
              >
                <X size={10} aria-hidden="true" />
              </button>
              {WORKSPACE_COLORS.map(c => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={color === c}
                  aria-label={`Color ${c}`}
                  className="cal-swatch cal-swatch-pick"
                  style={{ '--cal-chip-color': c } as React.CSSProperties}
                  onClick={() => setColor(prev => (prev === c ? '' : c))}
                />
              ))}
            </div>

            <input
              className="cal-input cal-input-compact"
              placeholder="Notes…"
              aria-label="Notes"
              value={notes}
              onChange={e => setNotes(e.target.value)}
            />

            <EventClassifyFields
              eventKind={eventKind}
              calendarId={calendarId}
              colorLabelId={colorLabelId}
              autoDecline={autoDeclineConflicts}
              location={location}
              conferencingLink={conferencingLink}
              calendars={calendars}
              colorLabels={colorLabels}
              showPlaceInputs={showRich}
              onEventKind={setEventKind}
              onCalendar={setCalendarId}
              onColorLabel={lbl => setColorLabelId(lbl?.id ?? '')}
              onAutoDecline={setAutoDeclineConflicts}
              onLocationChange={setLocation}
              onConferencingChange={setConferencingLink}
            />

            {repeatFreq !== 'none' && (
              <div className="cal-recur-ext">
                <div className="row-4px" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  {repeatFreq !== 'weekdays' && (
                    <label className="row-4px" style={{ alignItems: 'center', fontSize: 'var(--text-2xs)' }}>
                      <span>Every</span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        aria-label="Repeat interval"
                        className="cal-input cal-input-compact no-spinner"
                        style={{ width: '46px' }}
                        value={repeatInterval}
                        onChange={e => setRepeatInterval(Math.max(1, Number(e.target.value) || 1))}
                      />
                    </label>
                  )}
                  {repeatFreq === 'weekly' && (
                    <div className="row-4px">
                      {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((wd, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className="cal-toggle-chip"
                          style={{ padding: '2px 5px', fontSize: 'var(--text-2xs)' }}
                          aria-pressed={repeatWeekdays.includes(idx)}
                          onClick={() => setRepeatWeekdays(prev => prev.includes(idx) ? prev.filter(x => x !== idx) : [...prev, idx].sort())}
                        >
                          {wd}
                        </button>
                      ))}
                    </div>
                  )}
                  {repeatFreq === 'monthly' && (
                    <div className="row-4px" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                      <select
                        aria-label="Monthly pattern"
                        className="cal-input cal-select cal-select-compact"
                        value={monthlyMode}
                        onChange={e => setMonthlyMode(e.target.value as 'date' | 'nthWeekday')}
                      >
                        <option value="date">Same date</option>
                        <option value="nthWeekday">Nth weekday</option>
                      </select>
                      {monthlyMode === 'nthWeekday' && (
                        <>
                          <select
                            aria-label="Nth week"
                            className="cal-input cal-select cal-select-compact"
                            value={nthWeek}
                            onChange={e => setNthWeek(Number(e.target.value))}
                          >
                            <option value={1}>1st</option>
                            <option value={2}>2nd</option>
                            <option value={3}>3rd</option>
                            <option value={4}>4th</option>
                            <option value={-1}>Last</option>
                          </select>
                          <select
                            aria-label="Weekday"
                            className="cal-input cal-select cal-select-compact"
                            value={nthWeekday}
                            onChange={e => setNthWeekday(Number(e.target.value))}
                          >
                            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => (
                              <option key={i} value={i}>{d}</option>
                            ))}
                          </select>
                        </>
                      )}
                    </div>
                  )}
                </div>

                <div className="row-4px" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="text-sub" style={{ fontSize: 'var(--text-2xs)' }}>Ends:</span>
                  <select
                    aria-label="Repeat ends"
                    className="cal-input cal-select cal-select-compact"
                    value={repeatEndMode}
                    onChange={e => setRepeatEndMode(e.target.value as 'never' | 'until' | 'count')}
                  >
                    <option value="never">Never</option>
                    <option value="until">On date</option>
                    <option value="count">After N times</option>
                  </select>
                  {repeatEndMode === 'until' && (
                    <input
                      type="date"
                      aria-label="Repeat until date"
                      className="cal-input cal-input-compact cal-datetime-input"
                      value={repeatUntilStr}
                      onChange={e => setRepeatUntilStr(e.target.value)}
                    />
                  )}
                  {repeatEndMode === 'count' && (
                    <input
                      type="number"
                      min={1}
                      max={500}
                      aria-label="Occurrence count"
                      className="cal-input cal-input-compact no-spinner"
                      style={{ width: '56px' }}
                      value={repeatCount}
                      onChange={e => setRepeatCount(Math.max(1, Number(e.target.value) || 1))}
                    />
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              className="cal-toggle-chip"
              aria-expanded={showRich}
              onClick={() => setShowRich(v => !v)}
            >
              <MapPin size={11} aria-hidden="true" />
              <span>{showRich ? 'Hide event metadata' : 'Location, guests & attachments…'}</span>
            </button>

            {showRich && (
              <div className="cal-rich-fields">
                <div className="cal-quick-field">
                  <Users size={12} aria-hidden="true" className="cal-quick-icon" />
                  <input
                    className="cal-input cal-input-compact"
                    placeholder="Add guest (name or email) + Enter…"
                    aria-label="Add guest"
                    value={guestDraft}
                    onChange={e => setGuestDraft(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && guestDraft.trim()) {
                        e.preventDefault()
                        setGuests(prev => [...prev, parseGuestDraft(guestDraft)])
                        setGuestDraft('')
                      }
                    }}
                  />
                </div>
                {guests.length > 0 && (
                  <div className="row-4px" style={{ flexWrap: 'wrap' }}>
                    {guests.map((g, idx) => (
                      <span key={idx} className="cal-extra-date-chip">
                        <span>{g.name}</span>
                        <button type="button" onClick={() => setGuests(prev => prev.filter((_, i) => i !== idx))} aria-label={`Remove ${g.name}`}>
                          <X size={10} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="cal-quick-field">
                  <Paperclip size={12} aria-hidden="true" className="cal-quick-icon" />
                  <input
                    className="cal-input cal-input-compact"
                    placeholder="Add attachment name + Enter…"
                    aria-label="Add attachment"
                    value={attachmentDraft}
                    onChange={e => setAttachmentDraft(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && attachmentDraft.trim()) {
                        e.preventDefault()
                        setAttachments(prev => [...prev, { name: attachmentDraft.trim() }])
                        setAttachmentDraft('')
                      }
                    }}
                  />
                </div>
                {attachments.length > 0 && (
                  <div className="row-4px" style={{ flexWrap: 'wrap' }}>
                    {attachments.map((a, idx) => (
                      <span key={idx} className="cal-extra-date-chip">
                        <span>{a.name}</span>
                        <button type="button" onClick={() => setAttachments(prev => prev.filter((_, i) => i !== idx))} aria-label={`Remove ${a.name}`}>
                          <X size={10} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="cal-popover-actions">
          <button
            type="button"
            className="cal-quick-more-btn"
            style={{ marginRight: 'auto' }}
            aria-expanded={showMore}
            onClick={() => setShowMore(v => !v)}
          >
            <span>{showMore ? 'Less' : 'More'}</span>
            {showMore ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
          </button>
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={!title.trim() || busy}>Add</button>
        </div>
      </form>
    </Popover>
  )
}
