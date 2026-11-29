/** at most one open instance; local time so DST doesn't shift "9am" */

type Frequency = 'daily' | 'weekly' | 'monthly' | 'yearly'

export interface RecurrenceRule {
  freq: Frequency
  /** at least 1 */
  interval: number
  /** 0 Sunday to 6 Saturday; empty means the start's weekday */
  byWeekday: number[]
  /** anchors time of day and day of month */
  startAt: number
  /** inclusive; null repeats forever */
  untilAt: number | null
  /** monthly mode: by day-of-month ('date') or by nth weekday ('nthWeekday') */
  monthlyMode?: 'date' | 'nthWeekday'
  /** 1..5 or -1 (last) when monthlyMode === 'nthWeekday' */
  nthWeek?: number
  /** 0 Sunday to 6 Saturday when monthlyMode === 'nthWeekday' */
  nthWeekday?: number
  /** maximum total occurrences from startAt; null repeats until untilAt */
  count?: number | null
}

/** the rule stays in main, the UI only shows main's description */
export interface RecurrenceSummary {
  id: string
  context: string
  title: string
  type: string
  active: boolean
  nextDue: number | null
  description: string
}

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** over a decade of dailies */
const MAX_STEPS = 4000

const clampInterval = (n: unknown): number => {
  const value = Math.floor(Number(n))
  return Number.isFinite(value) && value > 0 ? Math.min(value, 365) : 1
}

/** null over a patched guess, a bad rule spawns work forever */
export function normalizeRule(raw: unknown): RecurrenceRule | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>

  const freq = o.freq
  if (freq !== 'daily' && freq !== 'weekly' && freq !== 'monthly' && freq !== 'yearly') return null

  const startAt = Number(o.startAt)
  if (!Number.isFinite(startAt) || startAt <= 0) return null

  const untilRaw = o.untilAt
  const untilAt =
    untilRaw === null || untilRaw === undefined || untilRaw === ''
      ? null
      : Number.isFinite(Number(untilRaw))
        ? Number(untilRaw)
        : null

  // a window closing before it opens never fires
  if (untilAt !== null && untilAt < startAt) return null

  const byWeekday = Array.isArray(o.byWeekday)
    ? [...new Set(o.byWeekday.map(d => Math.floor(Number(d))).filter(d => d >= 0 && d <= 6))].sort(
        (a, b) => a - b
      )
    : []

  const monthlyMode = freq === 'monthly' && o.monthlyMode === 'nthWeekday' ? 'nthWeekday' : undefined
  const rawNthWeek = o.nthWeek !== undefined ? Math.floor(Number(o.nthWeek)) : undefined
  const nthWeek =
    monthlyMode === 'nthWeekday'
      ? rawNthWeek === -1 || (rawNthWeek !== undefined && rawNthWeek >= 1 && rawNthWeek <= 5)
        ? rawNthWeek
        : Math.min(4, Math.ceil(new Date(startAt).getDate() / 7))
      : undefined
  const rawNthWeekday = o.nthWeekday !== undefined ? Math.floor(Number(o.nthWeekday)) : undefined
  const nthWeekday =
    monthlyMode === 'nthWeekday'
      ? rawNthWeekday !== undefined && rawNthWeekday >= 0 && rawNthWeekday <= 6
        ? rawNthWeekday
        : new Date(startAt).getDay()
      : undefined

  const countRaw = o.count
  const count =
    countRaw === null || countRaw === undefined || countRaw === ''
      ? null
      : Number.isFinite(Number(countRaw)) && Math.floor(Number(countRaw)) >= 1
        ? Math.min(500, Math.floor(Number(countRaw)))
        : null

  return {
    freq,
    interval: clampInterval(o.interval),
    // weekdays only for weekly rules
    byWeekday: freq === 'weekly' ? byWeekday : [],
    startAt,
    untilAt,
    ...(monthlyMode ? { monthlyMode, nthWeek, nthWeekday } : {}),
    ...(count !== null ? { count } : {})
  }
}

/** copies the anchor's time */
function withAnchorTime(date: Date, anchor: Date): Date {
  const out = new Date(date)
  out.setHours(anchor.getHours(), anchor.getMinutes(), anchor.getSeconds(), anchor.getMilliseconds())
  return out
}

function addDays(date: Date, days: number): Date {
  const out = new Date(date)
  out.setDate(out.getDate() + days)
  return out
}

/** clamp to the month's length so the 31st doesn't drift into March */
function addMonthsClamped(date: Date, months: number, anchorDayOfMonth: number): Date {
  const out = new Date(date)
  out.setDate(1)
  out.setMonth(out.getMonth() + months)
  const daysInMonth = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate()
  out.setDate(Math.min(anchorDayOfMonth, daysInMonth))
  return out
}

/** nth weekday in target month (nthWeek 1..5 or -1 for last); returns null if 5th doesn't exist */
function nthWeekdayInMonth(year: number, month: number, nthWeek: number, weekday: number, anchor: Date): Date | null {
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  let dayOfMonth: number
  if (nthWeek === -1) {
    const lastDow = new Date(year, month, daysInMonth).getDay()
    const diff = (lastDow - weekday + 7) % 7
    dayOfMonth = daysInMonth - diff
  } else {
    const firstDow = new Date(year, month, 1).getDay()
    const offset = (weekday - firstDow + 7) % 7
    dayOfMonth = 1 + offset + (nthWeek - 1) * 7
    if (dayOfMonth > daysInMonth) return null
  }
  const d = new Date(year, month, dayOfMonth)
  return withAnchorTime(d, anchor)
}

const ORDINALS: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', [-1]: 'last' }

/** strictly after, so completing one can't return it again */
export function nextOccurrence(rule: RecurrenceRule, after: number): number | null {
  const anchor = new Date(rule.startAt)
  const anchorDayOfMonth = anchor.getDate()
  const maxCount = rule.count ?? null
  const isNthMonthly = rule.freq === 'monthly' && rule.monthlyMode === 'nthWeekday'

  if (!isNthMonthly && maxCount === null && rule.startAt > after) {
    return rule.untilAt !== null && rule.startAt > rule.untilAt ? null : rule.startAt
  }

  let cursor = new Date(rule.startAt)
  let monthIndex = 0
  let steps = 0
  let occurrenceCount = 0

  // fast-forward whole periods first when count is unlimited
  if (maxCount === null && !isNthMonthly) {
    if (rule.freq === 'daily') {
      const periodDays = rule.interval
      const elapsedDays = Math.floor((after - rule.startAt) / 86_400_000)
      const jump = Math.max(0, Math.floor(elapsedDays / periodDays) * periodDays)
      cursor = withAnchorTime(addDays(cursor, jump), anchor)
    } else if (rule.freq === 'weekly') {
      const elapsedWeeks = Math.floor((after - rule.startAt) / (7 * 86_400_000))
      const jump = Math.max(0, Math.floor(elapsedWeeks / rule.interval) * rule.interval - 1)
      cursor = withAnchorTime(addDays(cursor, jump * 7), anchor)
    } else if (rule.freq === 'monthly') {
      const monthsElapsed =
        (new Date(after).getFullYear() - anchor.getFullYear()) * 12 +
        (new Date(after).getMonth() - anchor.getMonth())
      const jump = Math.max(0, Math.floor(monthsElapsed / rule.interval) * rule.interval - rule.interval)
      cursor = withAnchorTime(addMonthsClamped(cursor, jump, anchorDayOfMonth), anchor)
    } else {
      const yearsElapsed = new Date(after).getFullYear() - anchor.getFullYear()
      const jump = Math.max(0, Math.floor(yearsElapsed / rule.interval) * rule.interval - rule.interval)
      cursor = withAnchorTime(addMonthsClamped(cursor, jump * 12, anchorDayOfMonth), anchor)
    }
  }

  while (steps < MAX_STEPS) {
    steps++

    let candidate: Date | null = cursor
    if (isNthMonthly) {
      const totalMonths = anchor.getFullYear() * 12 + anchor.getMonth() + monthIndex * rule.interval
      const y = Math.floor(totalMonths / 12)
      const m = totalMonths % 12
      candidate = nthWeekdayInMonth(y, m, rule.nthWeek ?? 1, rule.nthWeekday ?? anchor.getDay(), anchor)
    }

    if (candidate) {
      const time = candidate.getTime()
      if (rule.untilAt !== null && time > rule.untilAt) return null
      const matchesWeekly = rule.freq !== 'weekly' || rule.byWeekday.length === 0 || rule.byWeekday.includes(candidate.getDay())
      if (time >= rule.startAt && matchesWeekly) {
        occurrenceCount++
        if (maxCount !== null && occurrenceCount > maxCount) return null
        if (time > after) return time
      }
    }

    if (rule.freq === 'daily') {
      cursor = withAnchorTime(addDays(cursor, rule.interval), anchor)
    } else if (rule.freq === 'weekly') {
      // walk days to land on each chosen one, interval applies per week
      cursor = rule.byWeekday.length > 0
        ? withAnchorTime(addDays(cursor, 1), anchor)
        : withAnchorTime(addDays(cursor, rule.interval * 7), anchor)
    } else if (isNthMonthly) {
      monthIndex++
    } else if (rule.freq === 'monthly') {
      cursor = withAnchorTime(addMonthsClamped(cursor, rule.interval, anchorDayOfMonth), anchor)
    } else {
      cursor = withAnchorTime(addMonthsClamped(cursor, rule.interval * 12, anchorDayOfMonth), anchor)
    }

    if (!isNthMonthly && rule.untilAt !== null && cursor.getTime() > rule.untilAt) return null
  }

  return null
}

/** for the UI and MCP output */
export function describeRule(rule: RecurrenceRule): string {
  const every = rule.interval === 1 ? '' : ` ${rule.interval}`

  let base: string
  if (rule.freq === 'daily') {
    base = rule.interval === 1 ? 'Every day' : `Every${every} days`
  } else if (rule.freq === 'weekly') {
    if (rule.byWeekday.length > 0) {
      const days = rule.byWeekday.map(d => WEEKDAY_NAMES[d]).join(', ')
      base = rule.interval === 1 ? `Every ${days}` : `Every${every} weeks on ${days}`
    } else {
      base = rule.interval === 1 ? 'Every week' : `Every${every} weeks`
    }
  } else if (rule.freq === 'monthly') {
    if (rule.monthlyMode === 'nthWeekday') {
      const ord = ORDINALS[rule.nthWeek ?? 1] ?? `${rule.nthWeek ?? 1}th`
      const dayName = WEEKDAY_NAMES[rule.nthWeekday ?? new Date(rule.startAt).getDay()]
      base = rule.interval === 1 ? `Monthly on the ${ord} ${dayName}` : `Every${every} months on the ${ord} ${dayName}`
    } else {
      const day = new Date(rule.startAt).getDate()
      base = rule.interval === 1 ? `Monthly on day ${day}` : `Every${every} months on day ${day}`
    }
  } else {
    const d = new Date(rule.startAt)
    const monthDay = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    base = rule.interval === 1 ? `Yearly on ${monthDay}` : `Every${every} years on ${monthDay}`
  }

  if (rule.untilAt !== null) {
    base += ` until ${new Date(rule.untilAt).toLocaleDateString()}`
  }
  if (rule.count != null && rule.count > 0) {
    base += `, ${rule.count} times`
  }
  return base
}
