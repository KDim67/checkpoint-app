// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  applyAutoDeclineConflicts,
  applySpeedyDuration,
  defaultWorkingHours,
  EMPTY_SEARCH_FILTER,
  formatTzAbbrev,
  matchesCalendarSearch,
  type CalendarEntry
} from '../src/shared/calendar'
import { describeRule, nextOccurrence, normalizeRule } from '../src/shared/recurrence'
import { step, titleOf, visibleDays, yearMonths } from '../src/renderer/src/components/calendar/layout'
import { computeTimeInsights } from '../src/renderer/src/lib/calendarInsights'

const makeEntry = (over: Partial<CalendarEntry>): CalendarEntry => ({
  id: 'e1',
  layer: 'due',
  title: 'Item',
  start: new Date(2026, 10, 2, 10, 0).getTime(),
  end: new Date(2026, 10, 2, 11, 0).getTime(),
  allDay: false,
  days: 1,
  workspace: 'work',
  color: null,
  movable: true,
  state: 'open',
  ref: { kind: 'item', id: 'e1' },
  detail: 'Task',
  ...over
})

describe('Custom Recurrence (nth weekday & count)', () => {
  it('calculates monthly nth weekday (2nd Tuesday) and describes it cleanly', () => {
    // Anchor on Nov 10, 2026 (2nd Tuesday of Nov 2026)
    const startAt = new Date(2026, 10, 10, 9, 30).getTime()
    const rule = normalizeRule({
      freq: 'monthly',
      interval: 1,
      byWeekday: [],
      startAt,
      untilAt: null,
      monthlyMode: 'nthWeekday',
      nthWeek: 2,
      nthWeekday: 2
    })
    expect(rule).not.toBeNull()
    if (!rule) return
    expect(describeRule(rule)).toBe('Monthly on the 2nd Tuesday')
    const decOcc = nextOccurrence(rule, startAt)
    expect(decOcc).not.toBeNull()
    if (decOcc === null) return
    const dec = new Date(decOcc)
    expect(dec.getFullYear()).toBe(2026)
    expect(dec.getMonth()).toBe(11) // December
    expect(dec.getDate()).toBe(8) // 2nd Tuesday of Dec 2026 (Dec 1 is Tue -> Dec 8)
    expect(dec.getDay()).toBe(2)
  })

  it('supports last weekday of month (-1) and count occurrence cap', () => {
    const startAt = new Date(2026, 10, 27, 14, 0).getTime() // Last Friday of Nov 2026
    const rule = normalizeRule({
      freq: 'monthly',
      interval: 1,
      byWeekday: [],
      startAt,
      untilAt: null,
      monthlyMode: 'nthWeekday',
      nthWeek: -1,
      nthWeekday: 5,
      count: 2
    })
    expect(rule).not.toBeNull()
    if (!rule) return
    expect(describeRule(rule)).toBe('Monthly on the last Friday, 2 times')
    const occ2 = nextOccurrence(rule, startAt)
    expect(occ2).not.toBeNull()
    if (occ2 === null) return
    expect(new Date(occ2).getMonth()).toBe(11)
    expect(new Date(occ2).getDate()).toBe(25) // Dec 25, 2026 is Friday
    // 3rd occurrence exceeds count=2 -> null
    expect(nextOccurrence(rule, occ2)).toBeNull()
  })
})

describe('Year and Custom Calendar Views', () => {
  it('produces all 12 months for Year view and steps year-by-year', () => {
    const anchor = { year: 2026, month: 10, day: 27 }
    const days = visibleDays('year', anchor, 1)
    expect(days.length).toBe(365)
    expect(titleOf('year', anchor, days)).toBe('2026')
    expect(yearMonths(2026, 1).length).toBe(12)
    expect(step('year', anchor, 1).year).toBe(2027)
    expect(step('year', anchor, -1).year).toBe(2025)
  })

  it('produces clamped 2-7 days or 2-4 weeks for Custom view', () => {
    const anchor = { year: 2026, month: 10, day: 23 } // Monday
    expect(visibleDays('custom', anchor, 1, { unit: 'days', count: 4 })).toHaveLength(4)
    expect(visibleDays('custom', anchor, 1, { unit: 'days', count: 12 })).toHaveLength(7)
    expect(visibleDays('custom', anchor, 1, { unit: 'weeks', count: 3 })).toHaveLength(21)
    expect(visibleDays('custom', anchor, 1, { unit: 'weeks', count: 9 })).toHaveLength(28)
    expect(step('custom', anchor, 1, { unit: 'days', count: 4 })).toEqual({ year: 2026, month: 10, day: 27 })
    expect(step('custom', anchor, 1, { unit: 'weeks', count: 2 })).toEqual({ year: 2026, month: 11, day: 7 })
  })
})

describe('Speedy Meetings, Timezones, OOO Auto-Decline & Search Filters', () => {
  it('shortens 30m->25m and 60m->50m when Speedy Meetings is enabled', () => {
    expect(applySpeedyDuration(30, { enabled: true, mode: 'shorten', bufferMinutes: 5 })).toBe(25)
    expect(applySpeedyDuration(60, { enabled: true, mode: 'shorten', bufferMinutes: 5 })).toBe(50)
    expect(applySpeedyDuration(30, { enabled: false, mode: 'shorten', bufferMinutes: 5 })).toBe(30)
    expect(applySpeedyDuration(45, { enabled: true, mode: 'buffer', bufferMinutes: 10 })).toBe(35)
  })

  it('formats timezone short abbreviations safely', () => {
    expect(formatTzAbbrev('UTC')).toBe('UTC')
    expect(formatTzAbbrev('America/New_York').length).toBeGreaterThan(0)
  })

  it('auto-declines meetings overlapping OOO or Focus blocks with autoDeclineConflicts enabled', () => {
    const ooo = makeEntry({
      id: 'ooo',
      title: 'Annual Leave',
      eventKind: 'ooo',
      autoDeclineConflicts: true,
      start: new Date(2026, 10, 2, 9, 0).getTime(),
      end: new Date(2026, 10, 2, 17, 0).getTime()
    })
    const conflictingMeeting = makeEntry({
      id: 'm1',
      title: 'Vendor Call',
      eventKind: 'event',
      guests: [{ name: 'Alex', rsvp: 'pending' }],
      start: new Date(2026, 10, 2, 11, 0).getTime(),
      end: new Date(2026, 10, 2, 12, 0).getTime()
    })
    const safeMeeting = makeEntry({
      id: 'm2',
      title: 'Next Day Sync',
      eventKind: 'event',
      start: new Date(2026, 10, 3, 11, 0).getTime(),
      end: new Date(2026, 10, 3, 12, 0).getTime()
    })
    const out = applyAutoDeclineConflicts([ooo, conflictingMeeting, safeMeeting])
    expect(out.find(e => e.id === 'm1')?.declinedReason).toContain('Annual Leave')
    expect(out.find(e => e.id === 'm2')?.declinedReason).toBeUndefined()
  })

  it('filters entries across all Advanced Search criteria', () => {
    const e = makeEntry({
      calendarId: 'work',
      colorLabel: { id: 'deep-work', name: 'Deep Work', color: '#8b5cf6' },
      location: 'Room 402',
      guests: [{ name: 'Maya Lin', email: 'maya@studio.dev', rsvp: 'yes' }]
    })
    expect(matchesCalendarSearch(e, { ...EMPTY_SEARCH_FILTER, calendarId: 'work', colorLabelId: 'deep-work', participant: 'maya', location: '402', fromDate: '2026-11-01', toDate: '2026-11-05' })).toBe(true)
    expect(matchesCalendarSearch(e, { ...EMPTY_SEARCH_FILTER, participant: 'nobody' })).toBe(false)
    expect(matchesCalendarSearch(e, { ...EMPTY_SEARCH_FILTER, fromDate: '2026-11-10' })).toBe(false)
  })
})

describe('Time Insights Aggregation (Analytics)', () => {
  it('computes 1:1 vs group meetings, Focus Time, unscheduled hours, color labels & top collaborators', () => {
    const mon = new Date(2026, 10, 2, 0, 0, 0, 0).getTime()
    const nextMon = new Date(2026, 10, 9, 0, 0, 0, 0).getTime()
    const lblMtg = { id: 'meeting', name: 'Meeting', color: '#0ea5e9' }
    const lblDeep = { id: 'deep-work', name: 'Deep Work', color: '#8b5cf6' }

    const entries: CalendarEntry[] = [
      makeEntry({
        id: '1on1',
        title: '1:1',
        start: new Date(2026, 10, 2, 10, 0).getTime(),
        end: new Date(2026, 10, 2, 11, 0).getTime(),
        colorLabel: lblMtg,
        guests: [{ name: 'Maya', email: 'maya@dev', rsvp: 'yes' }]
      }),
      makeEntry({
        id: 'grp',
        title: 'Sprint Planning',
        start: new Date(2026, 10, 3, 10, 0).getTime(),
        end: new Date(2026, 10, 3, 12, 0).getTime(),
        colorLabel: lblMtg,
        guests: [
          { name: 'Maya', email: 'maya@dev', rsvp: 'yes' },
          { name: 'Alex', email: 'alex@dev', rsvp: 'maybe' },
          { name: 'Decliner', email: 'no@dev', rsvp: 'no' }
        ]
      }),
      makeEntry({
        id: 'declined-overlap',
        title: 'Declined Sync',
        eventKind: 'event',
        declinedReason: 'Auto-declined: conflicts with OOO',
        start: new Date(2026, 10, 4, 14, 0).getTime(),
        end: new Date(2026, 10, 4, 15, 0).getTime(),
        guests: [{ name: 'Maya', email: 'maya@dev', rsvp: 'pending' }]
      }),
      makeEntry({
        id: 'weekend-ooo',
        title: 'Saturday OOO',
        eventKind: 'ooo',
        allDay: true,
        start: Date.UTC(2026, 10, 7), // Saturday
        end: null
      }),
      makeEntry({
        id: 'foc',
        layer: 'focus',
        eventKind: 'focus',
        title: 'Focus',
        start: new Date(2026, 10, 4, 14, 0).getTime(),
        end: new Date(2026, 10, 4, 16, 30).getTime(),
        colorLabel: lblDeep
      })
    ]

    const summary = computeTimeInsights(entries, mon, nextMon, defaultWorkingHours(9, 17), 'Week')
    expect(summary.oneOnOneHours).toBe(1)
    expect(summary.groupMeetingHours).toBe(2)
    expect(summary.meetingHours).toBe(3)
    expect(summary.focusHours).toBe(2.5)
    expect(summary.oooHours).toBe(0) // Saturday OOO has 0 working shifts
    expect(summary.workingHoursTotal).toBe(40)
    expect(summary.unscheduledHours).toBe(34.5)
    expect(summary.byColorLabel[0].name).toBe('Meeting')
    expect(summary.byColorLabel[0].hours).toBe(3)
    expect(summary.topCollaborators[0].name).toBe('Maya')
    expect(summary.topCollaborators[0].hours).toBe(3)
    expect(summary.topCollaborators.some(c => c.name === 'Decliner')).toBe(false)
  })
})
