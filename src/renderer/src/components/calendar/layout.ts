/** where entries go on screen; plain functions, so the placing is tested without a browser */

import {
  addDays,
  coversDay,
  dayBounds,
  dayKey,
  entryDay,
  minutesOf,
  monthGrid,
  sameDay,
  weekOf,
  type CalendarEntry,
  type CalendarLayer
} from '../../../../shared/calendar'
import { DAY_MS, type CalendarDay } from '../../../../shared/dueDate'

export type CalendarViewKind = 'month' | 'week' | 'day' | 'agenda' | 'year' | 'custom'

export interface CustomSpan {
  unit: 'days' | 'weeks'
  count: number
}

export const AGENDA_DAYS = 30

/** layers shown per day as one count instead of one chip each */
export const COUNTED_LAYERS: CalendarLayer[] = ['log', 'commits']

export function clampCustomSpan(span?: CustomSpan): CustomSpan {
  if (!span) return { unit: 'days', count: 4 }
  const count = span.unit === 'weeks'
    ? Math.max(2, Math.min(4, Math.floor(span.count || 2)))
    : Math.max(2, Math.min(7, Math.floor(span.count || 4)))
  return { unit: span.unit, count }
}

export function visibleDays(view: CalendarViewKind, anchor: CalendarDay, weekStart: number, customSpan?: CustomSpan): CalendarDay[] {
  if (view === 'month') return monthGrid(anchor.year, anchor.month, weekStart)
  if (view === 'week') return weekOf(anchor, weekStart)
  if (view === 'day') return [anchor]
  if (view === 'year') {
    const out: CalendarDay[] = []
    for (let m = 0; m < 12; m++) {
      const len = new Date(anchor.year, m + 1, 0).getDate()
      for (let d = 1; d <= len; d++) out.push({ year: anchor.year, month: m, day: d })
    }
    return out
  }
  if (view === 'custom') {
    const span = clampCustomSpan(customSpan)
    if (span.unit === 'weeks') {
      const first = weekOf(anchor, weekStart)[0]
      return Array.from({ length: span.count * 7 }, (_, i) => addDays(first, i))
    }
    return Array.from({ length: span.count }, (_, i) => addDays(anchor, i))
  }
  return Array.from({ length: AGENDA_DAYS }, (_, i) => addDays(anchor, i))
}

/** local moments from the first day's midnight to the midnight after the last */
export function rangeOf(days: CalendarDay[]): { from: number; to: number } {
  return { from: dayBounds(days[0]).start, to: dayBounds(days[days.length - 1]).end }
}

/** the next or previous page: a month, a week, a day, a year, a custom span, or a month of agenda */
export function step(view: CalendarViewKind, anchor: CalendarDay, direction: 1 | -1, customSpan?: CustomSpan): CalendarDay {
  if (view === 'year') return { year: anchor.year + direction, month: anchor.month, day: 1 }
  if (view === 'month') {
    const d = new Date(anchor.year, anchor.month + direction, 1)
    return { year: d.getFullYear(), month: d.getMonth(), day: 1 }
  }
  if (view === 'day') return addDays(anchor, direction)
  if (view === 'custom') {
    const span = clampCustomSpan(customSpan)
    const stepDays = span.unit === 'weeks' ? span.count * 7 : span.count
    return addDays(anchor, direction * stepDays)
  }
  return addDays(anchor, direction * (view === 'week' ? 7 : AGENDA_DAYS))
}

export function titleOf(view: CalendarViewKind, anchor: CalendarDay, days: CalendarDay[], locale?: string): string {
  const fmt = (d: CalendarDay, options: Intl.DateTimeFormatOptions): string =>
    new Date(d.year, d.month, d.day).toLocaleDateString(locale, options)
  if (view === 'year') return String(anchor.year)
  if (view === 'month') return fmt(anchor, { month: 'long', year: 'numeric' })
  if (view === 'day') return fmt(anchor, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const first = days[0]
  const last = days[days.length - 1]
  const sameYear = first.year === last.year
  return `${fmt(first, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })} to ${fmt(last, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

export function yearMonths(year: number, weekStart: number, locale?: string): { month: number; name: string; days: CalendarDay[] }[] {
  return Array.from({ length: 12 }, (_, month) => ({
    month,
    name: new Date(year, month, 1).toLocaleDateString(locale, { month: 'long' }),
    days: monthGrid(year, month, weekStart)
  }))
}

export interface DayContents {
  /** chips, whole-day first, then by time */
  entries: CalendarEntry[]
  /** counted layers, folded into one figure each */
  counts: Partial<Record<CalendarLayer, CalendarEntry[]>>
  /** minutes of focus, for the month's total */
  focusMs: number
}

const byPlacement = (a: CalendarEntry, b: CalendarEntry): number =>
  Number(b.allDay) - Number(a.allDay) || a.start - b.start || a.title.localeCompare(b.title)

/** each day's share; a late entry shows on its own day and again on today, so nothing late hides in the past */
export function byDay(entries: CalendarEntry[], days: CalendarDay[], today: CalendarDay): Map<string, DayContents> {
  const out = new Map<string, DayContents>(days.map(d => [dayKey(d), { entries: [], counts: {}, focusMs: 0 }]))
  const todayKey = dayKey(today)
  for (const entry of entries) {
    for (const day of days) {
      if (!coversDay(entry, day)) continue
      const cell = out.get(dayKey(day))
      if (!cell) continue
      if (COUNTED_LAYERS.includes(entry.layer)) (cell.counts[entry.layer] ??= []).push(entry)
      else cell.entries.push(entry)
      if (entry.layer === 'focus' && entry.end !== null) {
        const { start, end } = dayBounds(day)
        cell.focusMs += Math.max(0, Math.min(entry.end, end) - Math.max(entry.start, start))
      }
    }
    const todayCell = out.get(todayKey)
    if (entry.state === 'late' && todayCell && !sameDay(entryDay(entry), today) && !todayCell.entries.includes(entry)) {
      todayCell.entries.push(entry)
    }
  }
  for (const cell of out.values()) cell.entries.sort(byPlacement)
  return out
}

/** whether an entry sits in the week's time grid rather than its all-day row; a day or longer reads better as a bar */
export const inTimeGrid = (entry: CalendarEntry): boolean =>
  !entry.allDay && !COUNTED_LAYERS.includes(entry.layer) && (entry.end === null || entry.end - entry.start < DAY_MS)

/** one entry's stretch across a row of days; a bar when it covers more than one */
export interface Segment {
  entry: CalendarEntry
  /** the column it starts on */
  start: number
  span: number
  lane: number
  /** it carries on from before the row, or past its end, so that edge is cut square */
  continuesBefore: boolean
  continuesAfter: boolean
}

/** lanes for one row: earlier and longer first, so a bar keeps one line across the row and single days fill the gaps */
export function laneRow(row: CalendarDay[], entriesOn: (day: CalendarDay) => CalendarEntry[]): Segment[] {
  const found: Omit<Segment, 'lane'>[] = []
  const seen = new Set<string>()
  row.forEach((day, column) => {
    for (const entry of entriesOn(day)) {
      // a late entry repeated on today stands alone there
      if (!coversDay(entry, day)) {
        found.push({ entry, start: column, span: 1, continuesBefore: false, continuesAfter: false })
        continue
      }
      if (seen.has(entry.id)) continue
      seen.add(entry.id)
      let last = column
      while (last + 1 < row.length && coversDay(entry, row[last + 1])) last++
      found.push({
        entry,
        start: column,
        span: last - column + 1,
        continuesBefore: column === 0 && coversDay(entry, addDays(day, -1)),
        continuesAfter: last === row.length - 1 && coversDay(entry, addDays(row[last], 1))
      })
    }
  })
  found.sort((a, b) => a.start - b.start || b.span - a.span || byPlacement(a.entry, b.entry))
  const taken: boolean[][] = []
  const free = (lane: number, from: number, span: number): boolean =>
    Array.from({ length: span }, (_, i) => taken[lane]?.[from + i] !== true).every(Boolean)
  return found.map(segment => {
    let lane = 0
    while (!free(lane, segment.start, segment.span)) lane++
    taken[lane] ??= []
    for (let i = 0; i < segment.span; i++) taken[lane][segment.start + i] = true
    return { ...segment, lane }
  })
}

/** what a cell draws in one lane: an entry starting there, a bar passing over from the left, or nothing */
export type Slot = { kind: 'start'; segment: Segment } | { kind: 'under' } | { kind: 'empty' }

/** a cell's lanes, up to maxLanes; whatever sits deeper is counted toward its More */
export function cellSlots(segments: Segment[], column: number, maxLanes: number): { slots: Slot[]; hidden: number } {
  const here = segments.filter(s => column >= s.start && column < s.start + s.span)
  const lanes = Math.min(maxLanes, Math.max(-1, ...here.map(s => s.lane)) + 1)
  const slots = Array.from({ length: lanes }, (_, lane): Slot => {
    const segment = here.find(s => s.lane === lane)
    if (!segment) return { kind: 'empty' }
    return segment.start === column ? { kind: 'start', segment } : { kind: 'under' }
  })
  return { slots, hidden: here.filter(s => s.lane >= maxLanes).length }
}

/** a timed entry with no length still needs room to be read and clicked */
export const MIN_BLOCK_MINUTES = 30
/** minimum visual height in minutes for short timed cards (maps to ~24-28px at 52px/hr) */
export const MIN_VISUAL_MINUTES = 28

export interface Placed {
  entry: CalendarEntry
  /** minutes from midnight, clipped to the day */
  top: number
  height: number
  column: number
  columns: number
  /** percentage left offset inside the day column (0..100) */
  leftPct: number
  /** percentage width inside the day column (0..100) */
  widthPct: number
  /** stacking layer inside the day column (increases for staggered foreground cards) */
  zIndex: number
}

export interface TimedOverflow {
  id: string
  top: number
  height: number
  leftPct: number
  widthPct: number
  zIndex: number
  entries: CalendarEntry[]
}

export interface TimedDayLayout {
  placed: Placed[]
  overflows: TimedOverflow[]
}

interface RawBlock {
  entry: CalendarEntry
  top: number
  /** actual timestamp end in minutes (used strictly for collision detection, never inflated) */
  actualEnd: number
  /** visual height in minutes (enforces readable minimum without causing false collisions) */
  height: number
}

const SAME_START_THRESHOLD_MIN = 15
const STAGGER_INDENT_PCT = 14
const MAX_STAGGER_DEPTH_INDENT = 42

function rawTimedBlocks(entries: CalendarEntry[], day: CalendarDay): RawBlock[] {
  const { start: dayStart, end: dayEnd } = dayBounds(day)
  return entries
    .filter(e => inTimeGrid(e) && coversDay(e, day))
    .map(entry => {
      const begin = Math.max(entry.start, dayStart)
      const hasExplicitEnd = entry.end !== null && entry.end > entry.start
      const rawFinish = hasExplicitEnd ? Math.min(entry.end as number, dayEnd) : begin
      const top = begin <= dayStart ? 0 : minutesOf(begin)
      const actualDurMin = hasExplicitEnd ? Math.max(1, (rawFinish - begin) / 60_000) : 15
      const actualEnd = Math.min(24 * 60, top + actualDurMin)
      const minLen = hasExplicitEnd ? Math.max(MIN_VISUAL_MINUTES, actualDurMin) : MIN_BLOCK_MINUTES
      const height = Math.min(minLen, 24 * 60 - top)
      return { entry, top, actualEnd, height }
    })
    // earlier start first; within close starts, higher priority first, then longer blocks first
    .sort((a, b) =>
      a.top - b.top ||
      ((b.entry.priority ?? 0) - (a.entry.priority ?? 0)) ||
      (b.actualEnd - b.top) - (a.actualEnd - a.top) ||
      a.entry.title.localeCompare(b.entry.title)
    )
}

function layoutCluster(
  cluster: RawBlock[],
  maxVisible: number
): { placed: Placed[]; overflow: TimedOverflow | null } {
  if (cluster.length === 0) return { placed: [], overflow: null }

  // check whether items share nearly identical start times or are staggered
  const minTop = Math.min(...cluster.map(b => b.top))
  const maxTop = Math.max(...cluster.map(b => b.top))
  const isStaggered = maxTop - minTop >= SAME_START_THRESHOLD_MIN

  // greedy column assignment using ACTUAL endpoints (no false overlaps for adjacent 15-min cards)
  const columnsOccupiedEnd: number[] = []
  const withCol = cluster.map(b => {
    let col = 0
    while (col < columnsOccupiedEnd.length && columnsOccupiedEnd[col] > b.top) col++
    columnsOccupiedEnd[col] = b.actualEnd
    return { ...b, column: col }
  })

  const totalCols = Math.max(1, columnsOccupiedEnd.length)

  // enforce density cap if concurrent/cluster count exceeds maxVisible
  if (Number.isFinite(maxVisible) && withCol.length > maxVisible) {
    const visibleSlots = Math.max(1, maxVisible - 1)
    // prioritize high-priority and earliest-starting items for visible slots
    const ranked = [...withCol].sort((a, b) =>
      ((b.entry.priority ?? 0) - (a.entry.priority ?? 0)) ||
      a.top - b.top ||
      a.column - b.column
    )
    const kept = ranked.slice(0, visibleSlots)
    const hidden = ranked.slice(visibleSlots).map(x => x.entry)
    const totalVisible = visibleSlots + 1 // final slot holds +N more pill
    const slotWidth = 100 / totalVisible

    const placed: Placed[] = kept.map((b, idx) => ({
      entry: b.entry,
      top: b.top,
      height: b.height,
      column: idx,
      columns: totalVisible,
      leftPct: idx * slotWidth,
      widthPct: slotWidth,
      zIndex: 2 + idx
    }))

    const overflowTop = Math.min(...ranked.slice(visibleSlots).map(b => b.top))
    const overflow: TimedOverflow = {
      id: `overflow:${overflowTop}:${hidden.map(e => e.id).join(',')}`,
      top: overflowTop,
      height: MIN_VISUAL_MINUTES,
      leftPct: visibleSlots * slotWidth,
      widthPct: slotWidth,
      zIndex: 2 + visibleSlots,
      entries: withCol.map(b => b.entry)
    }
    return { placed, overflow }
  }

  if (!isStaggered) {
    // identical / near-identical start times: equal horizontal split
    // ensure high-priority sits in leftmost column when starts are within threshold
    const ordered = [...withCol].sort((a, b) =>
      ((b.entry.priority ?? 0) - (a.entry.priority ?? 0)) ||
      a.top - b.top ||
      a.column - b.column
    )
    const slotWidth = 100 / totalCols
    const placed: Placed[] = ordered.map((b, idx) => {
      const col = totalCols === ordered.length ? idx : b.column
      return {
        entry: b.entry,
        top: b.top,
        height: b.height,
        column: col,
        columns: totalCols,
        leftPct: col * slotWidth,
        widthPct: slotWidth,
        zIndex: 2 + ((b.entry.priority ?? 0) >= 3 ? 1 : 0)
      }
    })
    return { placed, overflow: null }
  }

  // staggered start times (cascading Google Calendar layers):
  // longer blocks sit behind shorter blocks; later-starting items layer forward & indent right
  const buckets: number[] = []
  for (const b of withCol) {
    if (!buckets.some(t => Math.abs(t - b.top) < SAME_START_THRESHOLD_MIN)) {
      buckets.push(b.top)
    }
  }
  buckets.sort((a, b) => a - b)

  const bucketIndexOf = (top: number): number => {
    let best = 0
    let bestDist = Infinity
    for (let i = 0; i < buckets.length; i++) {
      const d = Math.abs(buckets[i] - top)
      if (d < bestDist) {
        bestDist = d
        best = i
      }
    }
    return best
  }

  // group peers within the same start bucket so simultaneous staggered items split cleanly side by side
  const byBucket = new Map<number, typeof withCol>()
  for (const b of withCol) {
    const bi = bucketIndexOf(b.top)
    const list = byBucket.get(bi) ?? []
    list.push(b)
    byBucket.set(bi, list)
  }

  const placed: Placed[] = []
  for (const [bi, group] of byBucket.entries()) {
    // priority items stay left-most in their staggered layer; shorter items sit in front of longer ones
    group.sort((a, b) =>
      ((b.entry.priority ?? 0) - (a.entry.priority ?? 0)) ||
      (a.actualEnd - a.top) - (b.actualEnd - b.top) ||
      a.column - b.column
    )
    const indent = Math.min(MAX_STAGGER_DEPTH_INDENT, bi * STAGGER_INDENT_PCT)
    const availWidth = 100 - indent
    const subWidth = availWidth / group.length
    group.forEach((b, subIdx) => {
      const dur = b.actualEnd - b.top
      // later bucket increases zIndex; shorter blocks within a cluster get a boost over tall background blocks
      const shortBoost = dur <= 60 ? 1 : 0
      placed.push({
        entry: b.entry,
        top: b.top,
        height: b.height,
        column: b.column,
        columns: totalCols,
        leftPct: indent + subIdx * subWidth,
        widthPct: subWidth,
        zIndex: 2 + bi * 2 + shortBoost
      })
    })
  }

  return { placed, overflow: null }
}

/** pure, deterministic hourly grid overlap engine with Google Calendar clustering and density caps */
export function layoutTimedDay(
  entries: CalendarEntry[],
  day: CalendarDay,
  maxVisible = Infinity
): TimedDayLayout {
  const blocks = rawTimedBlocks(entries, day)
  if (blocks.length === 0) return { placed: [], overflows: [] }

  const clusters: RawBlock[][] = []
  let current: RawBlock[] = []
  let clusterActualEnd = -1

  for (const block of blocks) {
    // strict half-open collision: adjacent intervals (e.g. 10:00-10:15 & 10:15-10:30) NEVER share a cluster
    if (current.length > 0 && block.top >= clusterActualEnd) {
      clusters.push(current)
      current = []
      clusterActualEnd = -1
    }
    current.push(block)
    clusterActualEnd = Math.max(clusterActualEnd, block.actualEnd)
  }
  if (current.length > 0) clusters.push(current)

  const placed: Placed[] = []
  const overflows: TimedOverflow[] = []
  for (const cluster of clusters) {
    const res = layoutCluster(cluster, maxVisible)
    placed.push(...res.placed)
    if (res.overflow) overflows.push(res.overflow)
  }

  return { placed, overflows }
}

/** overlapping blocks share the width side by side, each cluster as wide as its busiest moment */
export function placeTimed(entries: CalendarEntry[], day: CalendarDay): Placed[] {
  return layoutTimedDay(entries, day, Infinity).placed
}

/** entries whose timestamps collide with at least one other timed entry on the same day (for Agenda view) */
export function findOverlappingIds(entries: CalendarEntry[]): Set<string> {
  const timed = entries
    .filter(e => !e.allDay)
    .map(e => ({
      id: e.id,
      start: e.start,
      end: e.end !== null && e.end > e.start ? e.end : e.start + 15 * 60_000
    }))
    .sort((a, b) => a.start - b.start)

  const overlapping = new Set<string>()
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      if (timed[j].start >= timed[i].end) break
      if (timed[i].start < timed[j].end && timed[j].start < timed[i].end) {
        overlapping.add(timed[i].id)
        overlapping.add(timed[j].id)
      }
    }
  }
  return overlapping
}

/** incomplete tasks/entries from past days (relative to today) to bundle into Today's Pending tasks bucket */
export function pendingOverdueEntries(entries: CalendarEntry[], today: CalendarDay): CalendarEntry[] {
  const seen = new Set<string>()
  const out: CalendarEntry[] = []
  for (const e of entries) {
    if (e.state !== 'late') continue
    if (sameDay(entryDay(e), today)) continue
    if (seen.has(e.id)) continue
    seen.add(e.id)
    out.push(e)
  }
  return out.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title))
}

/** the weekday names in the grid's order */
export function weekdayNames(weekStart: number, locale?: string): string[] {
  // 4 Jan 2026 was a Sunday
  return Array.from({ length: 7 }, (_, i) =>
    new Date(2026, 0, 4 + ((weekStart + i) % 7)).toLocaleDateString(locale, { weekday: 'short' }))
}
