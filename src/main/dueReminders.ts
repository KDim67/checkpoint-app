/** due_at never fired before; in main so it works unfocused, via the shared layer for quiet hours */

import { getDb } from './db'
import { getNotificationPolicy, notify } from './notificationService'
import { emitPluginEvent } from './pluginEvents'
import { DAY_MS, daysLate, isAllDay, remindAt } from '../shared/dueDate'

const CHECK_INTERVAL_MS = 15 * 60 * 1000
const STARTUP_DELAY_MS = 12_000

/** once per item per day, useful not naggy */
const DEDUPE_WINDOW_MS = 20 * 60 * 60 * 1000

/** older overdue work is backlog, not news */
const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000

function formatLead(minutes: number): string {
  if (minutes < 60) return `${minutes} min`
  if (minutes % 1440 === 0) {
    const d = minutes / 1440
    return `${d} day${d === 1 ? '' : 's'}`
  }
  if (minutes % 60 === 0) {
    const h = minutes / 60
    return `${h} hour${h === 1 ? '' : 's'}`
  }
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h}h ${m}m`
}

let timer: NodeJS.Timeout | null = null
let startupTimer: NodeJS.Timeout | null = null

interface DueRow {
  id: string
  title: string
  context: string
  due_at: number
  status: string
  metadata?: string
}

function itemReminderLeads(row: DueRow, defaultLead: number): number[] {
  const leads = new Set<number>()
  if (row.metadata) {
    try {
      const meta = JSON.parse(row.metadata) as { reminders?: unknown; reminderMinutes?: unknown }
      if (Array.isArray(meta.reminders)) {
        for (const v of meta.reminders) {
          const n = Math.floor(Number(v))
          if (Number.isFinite(n) && n >= 0 && n <= 10_080) leads.add(n)
        }
      }
      if (typeof meta.reminderMinutes === 'number' && Number.isFinite(meta.reminderMinutes) && meta.reminderMinutes >= 0) {
        leads.add(Math.min(Math.floor(meta.reminderMinutes), 10_080))
      }
    } catch {
      // ignore
    }
  }
  if (leads.size === 0) leads.add(defaultLead)
  return [...leads].sort((a, b) => b - a)
}

/** skips finished and week-old overdue work, or first run floods months of stale dates */
export function checkDueItems(now = Date.now()): number {
  let fired = 0
  try {
    const policy = getNotificationPolicy()
    const defaultLead = policy.dueLeadMinutes ?? 0
    const maxLookaheadMs = 10_080 * 60_000

    // a day wider each way, since a whole day is reminded of hours from its stored midnight; then narrowed exactly
    const rows = (getDb()
      .prepare(
        `SELECT id, title, context, due_at, status, metadata
         FROM items
         WHERE due_at IS NOT NULL
           AND due_at <= ?
           AND due_at >= ?
           AND status NOT IN ('done', 'archived')
         ORDER BY due_at`
      )
      .all(now + DAY_MS + maxLookaheadMs, now - LOOKBACK_MS - DAY_MS) as DueRow[])
      // a whole day is reminded of in its morning, a moment when it comes (shifted earlier by earliest reminder)
      .filter(row => {
        const leads = itemReminderLeads(row, defaultLead)
        const earliestTrigger = remindAt(row.due_at) - leads[0] * 60_000
        return earliestTrigger <= now && remindAt(row.due_at) >= now - LOOKBACK_MS
      })

    for (const row of rows) {
      const leads = itemReminderLeads(row, defaultLead)
      const late = daysLate(row.due_at, now)
      for (const leadMinutes of leads) {
        const triggerAt = remindAt(row.due_at) - leadMinutes * 60_000
        if (triggerAt > now) continue
        const isEarly = leadMinutes > 0 && remindAt(row.due_at) > now
        const body =
          late >= 1
            ? `${late} day${late === 1 ? '' : 's'} overdue · ${row.context}`
            : isEarly
              ? `Due in ${formatLead(leadMinutes)} · ${row.context}`
              : `${isAllDay(row.due_at) ? 'Due today' : 'Due now'} · ${row.context}`

        const delivered = notify({
          category: 'due',
          title: row.title || 'Untitled',
          body,
          // keyed by item + lead so multiple reminders per item each fire once
          dedupeKey: leads.length > 1 || leadMinutes !== defaultLead ? `due:${row.id}:${leadMinutes}` : `due:${row.id}`,
          dedupeWindowMs: DEDUPE_WINDOW_MS,
          itemId: row.id,
          now
        })
        if (delivered) {
          fired++
          emitPluginEvent('due:reminded', { itemId: row.id, title: row.title || 'Untitled' })
        }
      }
    }
  } catch (err) {
    console.error('[due] Check failed:', err)
  }
  return fired
}

export function initializeDueReminders(): void {
  shutdownDueReminders()
  startupTimer = setTimeout(() => {
    startupTimer = null
    checkDueItems()
  }, STARTUP_DELAY_MS)
  timer = setInterval(() => checkDueItems(), CHECK_INTERVAL_MS)
}

function shutdownDueReminders(): void {
  if (timer) { clearInterval(timer); timer = null }
  if (startupTimer) { clearTimeout(startupTimer); startupTimer = null }
}
