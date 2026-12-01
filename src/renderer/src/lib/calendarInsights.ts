import { defaultWorkingHours, type CalendarEntry, type WorkingHoursSchedule } from '../../../shared/calendar'
import { DAY_MS } from '../../../shared/dueDate'

export interface ColorLabelStat {
  id: string
  name: string
  color: string
  hours: number
  pct: number
}

export interface CollaboratorStat {
  key: string
  name: string
  email?: string
  hours: number
  meetings: number
}

export interface TimeInsightsSummary {
  rangeLabel: string
  workingHoursTotal: number
  meetingHours: number
  oneOnOneHours: number
  groupMeetingHours: number
  focusHours: number
  oooHours: number
  taskHours: number
  unscheduledHours: number
  byColorLabel: ColorLabelStat[]
  topCollaborators: CollaboratorStat[]
}

const DEFAULT_TIMED_MIN = 30
const HOUR_MS = 3_600_000

const overlapMs = (aStart: number, aEnd: number, bStart: number, bEnd: number): number =>
  Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart))

const shiftHoursForDay = (dow: number, schedule: WorkingHoursSchedule): number =>
  (schedule[dow] ?? []).reduce((sum, s) => sum + Math.max(0, s.endHour - s.startHour), 0)

function workingHoursInRange(from: number, to: number, schedule: WorkingHoursSchedule): number {
  let total = 0
  const cursor = new Date(from)
  cursor.setHours(0, 0, 0, 0)
  while (cursor.getTime() < to) {
    if (cursor.getTime() + DAY_MS > from) total += shiftHoursForDay(cursor.getDay(), schedule)
    cursor.setDate(cursor.getDate() + 1)
  }
  return total
}

function oooAllDayMs(entry: CalendarEntry, from: number, to: number, schedule: WorkingHoursSchedule): number {
  const utc = new Date(entry.start)
  let ms = 0
  for (let i = 0; i < Math.max(1, entry.days); i++) {
    const localDay = new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate() + i, 0, 0, 0, 0)
    if (overlapMs(localDay.getTime(), localDay.getTime() + DAY_MS, from, to) > 0) {
      ms += shiftHoursForDay(localDay.getDay(), schedule) * HOUR_MS
    }
  }
  return ms
}

/** Pure Time Insights aggregator for the Analytics page (Week or Month range) */
export function computeTimeInsights(
  entries: CalendarEntry[],
  from: number,
  to: number,
  schedule: WorkingHoursSchedule = defaultWorkingHours(),
  rangeLabel = 'This Week'
): TimeInsightsSummary {
  const workingHoursTotal = workingHoursInRange(from, to, schedule)
  let oneOnOneMs = 0
  let groupMeetingMs = 0
  let focusMs = 0
  let oooMs = 0
  let taskMs = 0
  let scheduledMs = 0

  const labelMap = new Map<string, { id: string; name: string; color: string; ms: number }>()
  const collabMap = new Map<string, { key: string; name: string; email?: string; ms: number; meetings: number }>()

  for (const e of entries) {
    if (e.declinedReason) continue

    if (e.allDay) {
      if (e.eventKind === 'ooo') {
        const dayOooMs = oooAllDayMs(e, from, to, schedule)
        oooMs += dayOooMs
        scheduledMs += dayOooMs
      }
      continue
    }

    const end = e.end && e.end > e.start ? e.end : e.start + DEFAULT_TIMED_MIN * 60_000
    const ms = overlapMs(e.start, end, from, to)
    if (ms <= 0) continue
    scheduledMs += ms

    const guestCount = e.guests?.length ?? 0
    if (e.layer === 'focus' || e.eventKind === 'focus') focusMs += ms
    else if (e.eventKind === 'ooo') oooMs += ms
    else if (guestCount === 1) oneOnOneMs += ms
    else if (guestCount >= 2 || e.eventKind === 'event' || e.layer === 'events') groupMeetingMs += ms
    else taskMs += ms

    const lbl = e.colorLabel
    const lblKey = lbl ? lbl.id : 'unlabeled'
    const lblName = lbl ? lbl.name : e.eventKind === 'focus' || e.layer === 'focus' ? 'Focus' : 'Other'
    const lblColor = lbl ? lbl.color : e.color ?? '#64748b'
    const prevLbl = labelMap.get(lblKey) ?? { id: lblKey, name: lblName, color: lblColor, ms: 0 }
    prevLbl.ms += ms
    labelMap.set(lblKey, prevLbl)

    if (e.guests?.length && e.state !== 'done') {
      for (const g of e.guests) {
        if (g.rsvp === 'no') continue
        const key = (g.email || g.name).toLowerCase()
        const cur = collabMap.get(key) ?? { key, name: g.name, email: g.email, ms: 0, meetings: 0 }
        cur.ms += ms
        cur.meetings += 1
        collabMap.set(key, cur)
      }
    }
  }

  const toHrs = (ms: number): number => Math.round((ms / HOUR_MS) * 10) / 10
  const oneOnOneHours = toHrs(oneOnOneMs)
  const groupMeetingHours = toHrs(groupMeetingMs)
  const totalLabeledMs = [...labelMap.values()].reduce((s, v) => s + v.ms, 0)

  return {
    rangeLabel,
    workingHoursTotal,
    meetingHours: Math.round((oneOnOneHours + groupMeetingHours) * 10) / 10,
    oneOnOneHours,
    groupMeetingHours,
    focusHours: toHrs(focusMs),
    oooHours: toHrs(oooMs),
    taskHours: toHrs(taskMs),
    unscheduledHours: Math.max(0, Math.round((workingHoursTotal - scheduledMs / HOUR_MS) * 10) / 10),
    byColorLabel: [...labelMap.values()]
      .sort((a, b) => b.ms - a.ms)
      .map(v => ({
        id: v.id,
        name: v.name,
        color: v.color,
        hours: toHrs(v.ms),
        pct: totalLabeledMs > 0 ? Math.round((v.ms / totalLabeledMs) * 100) : 0
      })),
    topCollaborators: [...collabMap.values()]
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 8)
      .map(c => ({ ...c, hours: toHrs(c.ms) }))
  }
}
