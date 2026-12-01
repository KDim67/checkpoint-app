import * as calendarApi from '../../data/calendar'
import * as recurrenceApi from '../../data/recurrence'
import { DEFAULT_COLOR_LABELS, DEFAULT_LOCAL_CALENDARS, defaultWorkingHours } from '../../../../shared/calendar'
import { DAY_MS, allDay, localDayOf } from '../../../../shared/dueDate'
import { setBoolSetting, setJsonSetting, getBoolSetting } from '../../lib/settings'

const SEEDED_SETTING = 'calendar_v2_seeded'

/** Seed realistic initial calendars, labels, meetings, Focus Time, and OOO once on an empty workspace */
export async function seedDemoWeekIfNeeded(workspace: string, hasExistingDueItems: boolean): Promise<boolean> {
  if (hasExistingDueItems) return false
  const already = await getBoolSetting(SEEDED_SETTING, false)
  if (already) return false

  await setBoolSetting(SEEDED_SETTING, true)
  await setJsonSetting('calendar_collections', DEFAULT_LOCAL_CALENDARS)
  await setJsonSetting('calendar_color_labels', DEFAULT_COLOR_LABELS)
  await setJsonSetting('calendar_working_hours', defaultWorkingHours(9, 17))

  const today = localDayOf(Date.now())
  const atHour = (dayOffset: number, hour: number, minute = 0): number =>
    new Date(today.year, today.month, today.day + dayOffset, hour, minute, 0, 0).getTime()

  const meetingLabel = DEFAULT_COLOR_LABELS.find(l => l.id === 'meeting') ?? DEFAULT_COLOR_LABELS[0]
  const deepWorkLabel = DEFAULT_COLOR_LABELS.find(l => l.id === 'deep-work') ?? DEFAULT_COLOR_LABELS[0]
  const designLabel = DEFAULT_COLOR_LABELS.find(l => l.id === 'design') ?? DEFAULT_COLOR_LABELS[0]

  await Promise.all([
    calendarApi.quickAdd({
      context: workspace,
      type: 'task',
      title: '1:1 Design Sync with Maya',
      due: atHour(0, 10, 0),
      durationMinutes: 30,
      calendarId: 'work',
      colorLabel: meetingLabel,
      color: meetingLabel.color,
      eventKind: 'event',
      location: 'Studio B / Meet',
      conferencingLink: 'https://meet.example.com/design-sync',
      guests: [{ name: 'Maya Lin', email: 'maya@studio.dev', rsvp: 'yes' }]
    }),
    calendarApi.quickAdd({
      context: workspace,
      type: 'task',
      title: 'Deep Focus: Architecture Spec',
      due: atHour(0, 13, 0),
      durationMinutes: 120,
      calendarId: 'work',
      colorLabel: deepWorkLabel,
      color: deepWorkLabel.color,
      eventKind: 'focus',
      autoDeclineConflicts: true,
      notes: 'Heads-down block with auto-decline active'
    }),
    calendarApi.quickAdd({
      context: workspace,
      type: 'task',
      title: 'Sprint Review (All Hands)',
      due: atHour(1, 11, 0),
      durationMinutes: 60,
      calendarId: 'work',
      colorLabel: designLabel,
      color: designLabel.color,
      eventKind: 'event',
      location: 'Main Room',
      guests: [
        { name: 'Alex Rivera', email: 'alex@studio.dev', rsvp: 'yes' },
        { name: 'Samira Patel', email: 'samira@studio.dev', rsvp: 'maybe' },
        { name: 'Jonas Berg', email: 'jonas@studio.dev', rsvp: 'pending' }
      ]
    }),
    calendarApi.quickAdd({
      context: workspace,
      type: 'task',
      title: 'Out of Office — Annual Leave',
      due: allDay(localDayOf(Date.now() + 2 * DAY_MS)),
      calendarId: 'personal',
      color: '#f59e0b',
      eventKind: 'ooo',
      autoDeclineConflicts: true,
      notes: 'Limited connectivity; conflicting invites declined automatically'
    })
  ])

  await recurrenceApi.create({
    context: workspace,
    title: 'Weekly Team Standup',
    type: 'task',
    rule: {
      freq: 'weekly',
      interval: 1,
      byWeekday: [1, 3],
      startAt: atHour(0, 9, 30),
      untilAt: null
    }
  }).catch(() => null)

  return true
}
