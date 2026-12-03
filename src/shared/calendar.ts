/** the calendar's one entry shape and its date maths; main fills entries, the renderer only places them */

import { DAY_MS, allDay, dueDay, isAllDay, localDayOf, moment, type CalendarDay } from './dueDate'

export const CALENDAR_LAYERS = [
  { id: 'due', label: 'Due cards and tasks', defaultOn: true },
  { id: 'repeats', label: 'Upcoming repeats', defaultOn: true },
  { id: 'renewals', label: 'Renewals', defaultOn: true },
  { id: 'focus', label: 'Focus sessions', defaultOn: true },
  { id: 'log', label: 'Log entries', defaultOn: true },
  // a busy repository fills every day, so it waits to be asked for
  { id: 'commits', label: 'Git commits', defaultOn: false },
  { id: 'events', label: 'Calendars you subscribe to', defaultOn: true }
] as const

export type CalendarLayer = typeof CALENDAR_LAYERS[number]['id']

/** what an entry opens, back where it lives */
export type CalendarRef =
  | { kind: 'item'; id: string }
  | { kind: 'recurrence'; id: string }
  | { kind: 'renewal'; id: string }
  | { kind: 'focus'; id: string }
  | { kind: 'commit'; workspace: string; hash: string }
  | { kind: 'event'; calendarId: string; uid: string }

export type GuestRsvp = 'yes' | 'no' | 'maybe' | 'pending'

export interface EventGuest {
  name: string
  email?: string
  rsvp: GuestRsvp
}

export interface EventAttachment {
  name: string
  url?: string
}

export interface ColorLabel {
  id: string
  name: string
  color: string
}

export interface CalendarCollection {
  id: string
  name: string
  color: string
  visible: boolean
}

export type EventKind = 'task' | 'event' | 'focus' | 'ooo'

export interface WorkingHoursShift {
  startHour: number
  endHour: number
}

/** 0=Sun..6=Sat -> array of split shifts */
export type WorkingHoursSchedule = Record<number, WorkingHoursShift[]>

export type WorkingLocationType = 'office' | 'home' | 'custom'

export interface WorkingLocationEntry {
  type: WorkingLocationType
  label?: string
}

export interface SpeedyMeetingsConfig {
  enabled: boolean
  mode: 'shorten' | 'buffer'
  bufferMinutes: number
}

export interface TimezoneSlot {
  zone: string
  label?: string
}

export interface TrashedCalendarEntry {
  id: string
  title: string
  context: string
  type: 'card' | 'task'
  status: string
  priority: number
  dueAt: number | null
  body: string
  metadata: string | null
  deletedAt: number
}

export interface CalendarEntry {
  /** unique within one answer, for keys */
  id: string
  layer: CalendarLayer
  title: string
  /** the dueDate encoding for whole days, a moment otherwise */
  start: number
  /** a moment, for things that take time: focus, events */
  end: number | null
  allDay: boolean
  /** whole days an all-day entry covers, 1 for most */
  days: number
  workspace: string | null
  /** a subscribed calendar's colour or card cover colour; the rest are coloured by layer or workspace */
  color: string | null
  coverMode?: 'full' | 'header'
  priority?: number
  tags?: { id: string; name: string; color: string }[]
  /** default timed tasks are 'free' unless explicitly marked 'busy' (or focus sessions) */
  availability?: 'free' | 'busy'
  calendarId?: string
  colorLabel?: ColorLabel | null
  eventKind?: EventKind
  location?: string
  conferencingLink?: string
  attachments?: EventAttachment[]
  guests?: EventGuest[]
  autoDeclineConflicts?: boolean
  declinedReason?: string
  /** only due cards and tasks; everything else is changed where it lives */
  movable: boolean
  /** why a due card can't be moved here, when its date belongs to a connected service */
  locked?: string
  state: 'open' | 'done' | 'late' | 'ghost' | 'warning' | null
  ref: CalendarRef
  /** a line under the title: a column, a renewal kind, a commit author, a place */
  detail: string | null
  /** an event's description, shown when it is opened */
  notes?: string
  /** reminder offsets in minutes before due/start */
  reminders?: number[]
}

export interface CalendarQuery {
  /** local moments bounding what is on screen */
  from: number
  to: number
  /** null means every workspace */
  workspaces: string[] | null
  layers: CalendarLayer[]
}

export interface CalendarProblem {
  layer: CalendarLayer
  message: string
}

export interface CalendarAnswer {
  entries: CalendarEntry[]
  /** a layer that failed says why, the others still draw */
  problems: CalendarProblem[]
}

/** a range to query wide enough for every whole day in it: those sit at midnight UTC, up to a day off local midnight */
export function paddedRange(from: number, to: number): { from: number; to: number } {
  return { from: from - DAY_MS, to: to + DAY_MS }
}

export const sameDay = (a: CalendarDay, b: CalendarDay): boolean =>
  a.year === b.year && a.month === b.month && a.day === b.day

export const dayKey = (d: CalendarDay): string => `${d.year}-${d.month + 1}-${d.day}`

/** local midnight of a day, and of the day after */
export function dayBounds(d: CalendarDay): { start: number; end: number } {
  return { start: new Date(d.year, d.month, d.day).getTime(), end: new Date(d.year, d.month, d.day + 1).getTime() }
}

export function addDays(d: CalendarDay, n: number): CalendarDay {
  // through the local calendar, so a clock change never skips or repeats a day
  return localDayOf(new Date(d.year, d.month, d.day + n, 12).getTime())
}

/** 0 Sunday to 6 Saturday, as Date counts; Intl numbers Monday 1 to Sunday 7 */
export function firstDayOfWeek(locale: string): number {
  try {
    const loc = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } }
    const info = loc.getWeekInfo?.() ?? loc.weekInfo
    if (info && info.firstDay >= 1 && info.firstDay <= 7) return info.firstDay % 7
  } catch {
    // an unknown locale falls back below
  }
  return 1
}

/** the seven days of the week holding a day */
export function weekOf(d: CalendarDay, weekStart: number): CalendarDay[] {
  const weekday = new Date(d.year, d.month, d.day).getDay()
  const back = (weekday - weekStart + 7) % 7
  const first = addDays(d, -back)
  return Array.from({ length: 7 }, (_, i) => addDays(first, i))
}

/** six whole weeks, so every month keeps the same height */
export function monthGrid(year: number, month: number, weekStart: number): CalendarDay[] {
  const first = weekOf({ year, month, day: 1 }, weekStart)[0]
  return Array.from({ length: 42 }, (_, i) => addDays(first, i))
}

/** the day an entry starts on, by the same rule as a due date */
export const entryDay = (entry: Pick<CalendarEntry, 'start' | 'allDay'>): CalendarDay =>
  entry.allDay ? dueDay(entry.start) : localDayOf(entry.start)

/** whether an entry shows on a day, counting the days an all-day one covers and a timed span past midnight */
export function coversDay(entry: CalendarEntry, d: CalendarDay): boolean {
  if (entry.allDay) {
    const first = entryDay(entry)
    const target = Date.UTC(d.year, d.month, d.day)
    const begin = Date.UTC(first.year, first.month, first.day)
    return target >= begin && target < begin + entry.days * DAY_MS
  }
  const { start, end } = dayBounds(d)
  const finish = Math.max(entry.end ?? entry.start, entry.start)
  // a span that ends exactly at midnight belongs to the day before
  return entry.start < end && (finish > start || entry.start >= start)
}

/** minutes after local midnight */
export function minutesOf(ms: number): number {
  const t = new Date(ms)
  return t.getHours() * 60 + t.getMinutes()
}

export const SNAP_MINUTES = 15

/** where something was dropped: a day, and in the week grid a time; null minutes is the all-day row or a month cell */
export interface DropTarget {
  day: CalendarDay
  minutes: number | null
  /** the all-day row of the week grid, which makes a timed item whole-day; a month cell keeps its time */
  allDayRow: boolean
}

/** the new due date for a drop: a month cell keeps the time, the all-day row clears it, a slot sets it */
export function dueForDrop(current: number, target: DropTarget): number {
  if (target.minutes !== null) {
    const snapped = Math.round(target.minutes / SNAP_MINUTES) * SNAP_MINUTES
    const hours = Math.min(23, Math.floor(snapped / 60))
    const minutes = snapped >= 24 * 60 ? 45 : snapped % 60
    return moment(new Date(target.day.year, target.day.month, target.day.day, hours, minutes))
  }
  if (target.allDayRow || isAllDay(current)) return allDay(target.day)
  const time = new Date(current)
  return moment(new Date(target.day.year, target.day.month, target.day.day, time.getHours(), time.getMinutes(), time.getSeconds()))
}

export type Nudge = 'left' | 'right' | 'up' | 'down'

/** one key press of a keyboard move: a day sideways, a week up or down, or in the time grid a quarter hour */
export function nudgedDue(current: number, nudge: Nudge, inTimeGrid: boolean): number {
  if (inTimeGrid && !isAllDay(current) && (nudge === 'up' || nudge === 'down')) {
    const t = new Date(current)
    const minutes = t.getHours() * 60 + t.getMinutes()
    // to the next quarter hour, so a time off the grid lands on it
    const next = nudge === 'up'
      ? Math.ceil(minutes / SNAP_MINUTES) * SNAP_MINUTES - SNAP_MINUTES
      : Math.floor(minutes / SNAP_MINUTES) * SNAP_MINUTES + SNAP_MINUTES
    return moment(new Date(t.getFullYear(), t.getMonth(), t.getDate(), 0, next))
  }
  const day = entryDay({ start: current, allDay: isAllDay(current) })
  const by = nudge === 'left' ? -1 : nudge === 'right' ? 1 : nudge === 'up' ? -7 : 7
  return dueForDrop(current, { day: addDays(day, by), minutes: null, allDayRow: false })
}

/** the due date a new item made on a day or a slot starts with */
export function dueForNew(target: DropTarget): number {
  return target.minutes === null ? allDay(target.day) : dueForDrop(allDay(target.day), target)
}

/** 2h 10m; the month shows a day's focus as a total */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000)
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (h === 0) return `${m}m`
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

/** Short timezone abbreviation (e.g. EET, EST, PST) for multi-timezone headers & modals */
export function formatTzAbbrev(zone?: string | null, at = new Date()): string {
  try {
    const resolved = zone && zone.trim() ? zone.trim() : Intl.DateTimeFormat().resolvedOptions().timeZone
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: resolved,
      timeZoneName: 'short'
    }).formatToParts(at)
    const tz = parts.find(p => p.type === 'timeZoneName')?.value
    if (tz) return tz
  } catch {
    // invalid timezone name falls back cleanly
  }
  return 'LOC'
}

/** Speedy Meetings & smart buffer duration adjustment */
export function applySpeedyDuration(minutes: number, speedy?: SpeedyMeetingsConfig | null): number {
  if (!speedy?.enabled || minutes <= 5) return minutes
  if (speedy.mode === 'shorten') {
    if (minutes === 30) return 25
    if (minutes === 60) return 50
    if (minutes > 30 && minutes % 30 === 0) return Math.max(5, minutes - 5 * Math.round(minutes / 30))
    return Math.max(5, minutes - 5)
  }
  const buf = Math.max(1, Math.min(30, speedy.bufferMinutes || 5))
  return Math.max(5, minutes - buf)
}

/** Simulate auto-decline status on events colliding with OOO or Focus blocks that enable auto-decline */
export function applyAutoDeclineConflicts(entries: CalendarEntry[]): CalendarEntry[] {
  const blockers = entries.filter(
    e => (e.eventKind === 'ooo' || e.eventKind === 'focus') && e.autoDeclineConflicts && e.state !== 'done'
  )
  if (blockers.length === 0) return entries

  const effectiveRange = (e: CalendarEntry): { start: number; end: number } => {
    if (e.allDay) {
      const first = entryDay(e)
      const start = moment(new Date(first.year, first.month, first.day, 0, 0, 0, 0))
      return { start, end: start + Math.max(1, e.days) * DAY_MS }
    }
    const end = e.end && e.end > e.start ? e.end : e.start + 30 * 60_000
    return { start: e.start, end }
  }

  return entries.map(entry => {
    if (entry.eventKind === 'ooo' || entry.eventKind === 'focus' || entry.state === 'done') return entry
    const isMeeting = entry.eventKind === 'event' || (entry.guests && entry.guests.length > 0) || !entry.allDay
    if (!isMeeting) return entry
    const er = effectiveRange(entry)
    for (const blocker of blockers) {
      if (blocker.id === entry.id) continue
      const br = effectiveRange(blocker)
      if (er.start < br.end && br.start < er.end) {
        return {
          ...entry,
          declinedReason: `Auto-declined: conflicts with ${blocker.title}`
        }
      }
    }
    return entry
  })
}

export const DEFAULT_LOCAL_CALENDARS: CalendarCollection[] = [
  { id: 'personal', name: 'Personal', color: '#3b82f6', visible: true },
  { id: 'work', name: 'Work', color: '#10b981', visible: true },
  { id: 'holidays', name: 'Holidays', color: '#f59e0b', visible: true }
]

export const DEFAULT_COLOR_LABELS: ColorLabel[] = [
  { id: 'deep-work', name: 'Deep Work', color: '#8b5cf6' },
  { id: 'meeting', name: 'Meeting', color: '#0ea5e9' },
  { id: 'design', name: 'Design', color: '#ec4899' },
  { id: 'admin', name: 'Admin', color: '#64748b' },
  { id: 'urgent', name: 'Urgent', color: '#ef4444' }
]

export function defaultWorkingHours(startHour = 9, endHour = 17): WorkingHoursSchedule {
  const shift: WorkingHoursShift = { startHour, endHour }
  return {
    0: [],
    1: [{ ...shift }],
    2: [{ ...shift }],
    3: [{ ...shift }],
    4: [{ ...shift }],
    5: [{ ...shift }],
    6: []
  }
}

export interface CalendarSearchFilter {
  query: string
  calendarId: string
  colorLabelId: string
  participant: string
  location: string
  fromDate: string
  toDate: string
}

export const EMPTY_SEARCH_FILTER: CalendarSearchFilter = {
  query: '',
  calendarId: '',
  colorLabelId: '',
  participant: '',
  location: '',
  fromDate: '',
  toDate: ''
}

export function matchesCalendarSearch(entry: CalendarEntry, filter: CalendarSearchFilter): boolean {
  const q = filter.query.trim().toLowerCase()
  if (q) {
    const hay = [
      entry.title,
      entry.detail ?? '',
      entry.notes ?? '',
      entry.location ?? '',
      ...(entry.guests ?? []).map(g => `${g.name} ${g.email ?? ''}`)
    ]
      .join(' ')
      .toLowerCase()
    if (!hay.includes(q)) return false
  }
  if (filter.calendarId) {
    if (filter.calendarId.startsWith('sub:')) {
      const subId = filter.calendarId.slice(4)
      if (entry.ref.kind !== 'event' || entry.ref.calendarId !== subId) return false
    } else if (entry.calendarId !== filter.calendarId) {
      return false
    }
  }
  if (filter.colorLabelId && entry.colorLabel?.id !== filter.colorLabelId) return false
  const p = filter.participant.trim().toLowerCase()
  if (p) {
    const guests = entry.guests ?? []
    if (!guests.some(g => g.name.toLowerCase().includes(p) || (g.email?.toLowerCase().includes(p) ?? false))) {
      return false
    }
  }
  const loc = filter.location.trim().toLowerCase()
  if (loc) {
    const entryLoc = `${entry.location ?? ''} ${entry.detail ?? ''} ${entry.conferencingLink ?? ''}`.toLowerCase()
    if (!entryLoc.includes(loc)) return false
  }
  if (filter.fromDate) {
    const [y, m, d] = filter.fromDate.split('-').map(Number)
    if (y && m && d) {
      const fromMs = new Date(y, m - 1, d, 0, 0, 0, 0).getTime()
      const eDay = entryDay(entry)
      const entryStartMs = entry.allDay ? new Date(eDay.year, eDay.month, eDay.day, 0, 0, 0, 0).getTime() : entry.start
      if (entryStartMs < fromMs) return false
    }
  }
  if (filter.toDate) {
    const [y, m, d] = filter.toDate.split('-').map(Number)
    if (y && m && d) {
      const toMs = new Date(y, m - 1, d, 23, 59, 59, 999).getTime()
      const eDay = entryDay(entry)
      const entryStartMs = entry.allDay ? new Date(eDay.year, eDay.month, eDay.day, 12, 0, 0, 0).getTime() : entry.start
      if (entryStartMs > toMs) return false
    }
  }
  return true
}
