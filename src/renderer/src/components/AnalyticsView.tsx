import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Activity,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Flame,
  Hourglass,
  PieChart,
  Play,
  RefreshCw,
  Settings,
  Tag,
  TrendingUp,
  Users
} from 'lucide-react'
import { useAppStore } from '../store/appStore'
import type { AnalyticsData } from '../../../shared/types'
import { defaultWorkingHours, type WorkingHoursSchedule } from '../../../shared/calendar'
import * as analyticsApi from '../data/analytics'
import * as calendarApi from '../data/calendar'
import * as trackerApi from '../data/tracker'
import { computeTimeInsights, type TimeInsightsSummary } from '../lib/calendarInsights'
import { getJsonSetting } from '../lib/settings'
import { LoadingRegion } from './ui/Skeleton'

const ALLOCATION_COLORS = [
  'var(--color-secondary)',
  'var(--color-success)',
  'var(--color-info, #0ea5e9)',
  'var(--color-warning)',
  '#8b5cf6',
  '#ec4899',
  '#06b6d4',
  '#f97316'
]

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const DEFAULT_COLUMN_LABELS: Record<string, string> = {
  open: 'Backlog',
  backlog: 'Backlog',
  in_progress: 'In Progress',
  in_review: 'In Review',
  done: 'Done'
}

const formatColumnLabel = (status: string): string => {
  const lower = status.toLowerCase()
  if (DEFAULT_COLUMN_LABELS[lower]) return DEFAULT_COLUMN_LABELS[lower]
  const custom = status.match(/^col-(.+)-\d+$/)
  if (custom) {
    return custom[1]
      .replace(/-/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase())
  }
  return status.replace(/[_-]/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
}

const formatDuration = (ms: number): string => {
  if (ms <= 0) return '0s'
  const secs = ms / 1000
  const mins = secs / 60
  const hrs = mins / 60
  const days = hrs / 24
  if (days >= 1) return `${days.toFixed(1)}d`
  if (hrs >= 1) return `${hrs.toFixed(1)}h`
  if (mins >= 1) return `${mins.toFixed(1)}m`
  return `${secs.toFixed(0)}s`
}

const formatMinutes = (totalMins: number): string => {
  const safe = Math.max(0, Math.round(totalMins))
  const hrs = Math.floor(safe / 60)
  const mins = safe % 60
  if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`
  return `${mins}m`
}

const formatMsToHoursAndMins = (ms: number): string => formatMinutes(Math.floor(ms / 60000))

const formatDate = (timestamp: number): string =>
  new Date(timestamp).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })

const plural = (n: number, one: string, many: string): string => (n === 1 ? `${n} ${one}` : `${n} ${many}`)

const dateKey = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Deduplicates column entries that resolve to the same display label (e.g. legacy 'open' + 'backlog'). */
export function mergeColumnCycleTimes(
  rows: Array<{ column: string; avgMs: number; count?: number }>
): Array<{ column: string; label: string; avgMs: number; count: number }> {
  const grouped = new Map<string, { column: string; label: string; totalMs: number; count: number }>()
  for (const row of rows) {
    const label = formatColumnLabel(row.column)
    const key = label.toLowerCase()
    const count = Math.max(row.count || 0, 1)
    const existing = grouped.get(key)
    if (existing) {
      existing.totalMs += Math.max(0, row.avgMs) * count
      existing.count += count
    } else {
      grouped.set(key, {
        column: row.column,
        label,
        totalMs: Math.max(0, row.avgMs) * count,
        count
      })
    }
  }
  return Array.from(grouped.values())
    .map(g => ({
      column: g.column,
      label: g.label,
      avgMs: g.count > 0 ? g.totalMs / g.count : 0,
      count: g.count
    }))
    .sort((a, b) => b.avgMs - a.avgMs)
}

function computeCurrentStreak(heatmapMap: Map<string, number>, localToday: Date): number {
  let streak = 0
  const cursor = new Date(localToday.getTime())
  // Allow streak to continue if today has no logs yet as long as yesterday did
  if ((heatmapMap.get(dateKey(cursor)) || 0) === 0) {
    cursor.setDate(cursor.getDate() - 1)
  }
  while ((heatmapMap.get(dateKey(cursor)) || 0) > 0) {
    streak++
    cursor.setDate(cursor.getDate() - 1)
  }
  return streak
}

export default function AnalyticsView(): React.JSX.Element {
  const activeWorkspace = useAppStore(s => s.activeWorkspace)
  const workspaceList = useAppStore(s => s.workspaceList)
  const setView = useAppStore(s => s.setView)

  const [scopeAll, setScopeAll] = useState(false)
  const effectiveContext = scopeAll || activeWorkspace === 'all' ? null : activeWorkspace

  const activeWsEntry = useMemo(
    () => workspaceList.find(w => w.slug === activeWorkspace),
    [workspaceList, activeWorkspace]
  )
  const workspaceDisplayName = activeWsEntry?.name || activeWorkspace

  const [data, setData] = useState<AnalyticsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<'focus' | 'timeline' | 'insights'>('focus')
  const [insightsRange, setInsightsRange] = useState<'week' | 'month'>('week')
  const [insightsData, setInsightsData] = useState<TimeInsightsSummary | null>(null)
  const [insightsLoading, setInsightsLoading] = useState(false)
  const [timelineRange, setTimelineRange] = useState<'today' | 'yesterday' | 'week'>('today')
  const [timelineData, setTimelineData] = useState<{
    totalDurationMs: number
    byProcess: Array<{ processName: string; durationMs: number }>
    byContext: Array<{ context: string; durationMs: number }>
    byTitle: Array<{ windowTitle: string; processName: string; durationMs: number }>
  } | null>(null)
  const [timelineLoading, setTimelineLoading] = useState(false)

  const [hoveredHeatmapCell, setHoveredHeatmapCell] = useState<{
    dateStr: string
    count: number
    x: number
    y: number
  } | null>(null)

  const [hoveredLinePoint, setHoveredLinePoint] = useState<{
    week: string
    count: number
    x: number
    y: number
  } | null>(null)

  const [hoveredBar, setHoveredBar] = useState<{
    label: string
    avgMs: number
    count: number
    x: number
    y: number
  } | null>(null)

  const fetchData = useCallback(async () => {
    try {
      setLoading(true)
      const res = await analyticsApi.getAnalytics(effectiveContext)
      setData(res)
      setError(null)
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to load analytics dashboard'
      setError(errMsg)
    } finally {
      setLoading(false)
    }
  }, [effectiveContext])

  const fetchTimelineData = useCallback(async () => {
    setTimelineLoading(true)
    try {
      const now = Date.now()
      const todayStart = new Date()
      todayStart.setHours(0, 0, 0, 0)

      let start = todayStart.getTime()
      let end = now
      if (timelineRange === 'yesterday') {
        const yest = new Date()
        yest.setDate(yest.getDate() - 1)
        yest.setHours(0, 0, 0, 0)
        start = yest.getTime()
        const yestEnd = new Date(yest.getTime())
        yestEnd.setHours(23, 59, 59, 999)
        end = yestEnd.getTime()
      } else if (timelineRange === 'week') {
        const weekAgo = new Date()
        weekAgo.setDate(weekAgo.getDate() - 7)
        weekAgo.setHours(0, 0, 0, 0)
        start = weekAgo.getTime()
      }

      const res = await trackerApi.getActivityStats(effectiveContext, start, end)
      setTimelineData({
        totalDurationMs: res?.totalDurationMs || 0,
        byProcess: res?.byProcess || [],
        byContext: res?.byContext || [],
        byTitle: res?.byTitle || []
      })
    } catch (err) {
      console.error('Error fetching activity stats:', err)
    } finally {
      setTimelineLoading(false)
    }
  }, [timelineRange, effectiveContext])

  const fetchInsightsData = useCallback(async () => {
    setInsightsLoading(true)
    try {
      const nowDate = new Date()
      let from: number
      let to: number
      let label: string
      if (insightsRange === 'week') {
        const day = nowDate.getDay()
        const mondayOffset = day === 0 ? -6 : 1 - day
        const start = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() + mondayOffset, 0, 0, 0, 0)
        const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7, 0, 0, 0, 0)
        from = start.getTime()
        to = end.getTime()
        label = 'Current Week'
      } else {
        const start = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1, 0, 0, 0, 0)
        const end = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 1, 0, 0, 0, 0)
        from = start.getTime()
        to = end.getTime()
        label = nowDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      }
      const [res, schedule] = await Promise.all([
        calendarApi.entries({
          from,
          to,
          workspaces: effectiveContext ? [effectiveContext] : null,
          layers: ['due', 'focus', 'events']
        }),
        getJsonSetting<WorkingHoursSchedule>('calendar_working_hours', defaultWorkingHours(9, 17))
      ])
      const entries = res.ok ? res.value.entries : []
      setInsightsData(computeTimeInsights(entries, from, to, schedule, label))
    } catch (err) {
      console.error('Error computing time insights:', err)
    } finally {
      setInsightsLoading(false)
    }
  }, [insightsRange, effectiveContext])

  useEffect(() => {
    void fetchData()
  }, [fetchData])

  useEffect(() => {
    if (activeTab === 'timeline') void fetchTimelineData()
    else if (activeTab === 'insights') void fetchInsightsData()
  }, [activeTab, fetchTimelineData, fetchInsightsData])

  const handleRefresh = useCallback(() => {
    if (activeTab === 'timeline') void fetchTimelineData()
    else if (activeTab === 'insights') void fetchInsightsData()
    else void fetchData()
  }, [activeTab, fetchData, fetchTimelineData, fetchInsightsData])

  const isRefreshing =
    (activeTab === 'focus' && loading) ||
    (activeTab === 'timeline' && timelineLoading) ||
    (activeTab === 'insights' && insightsLoading)

  // Memoized heatmap grid + metrics
  const heatmapModel = useMemo(() => {
    const today = new Date()
    const localToday = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    const startDay = new Date(localToday.getTime() - 364 * 24 * 60 * 60 * 1000)
    const startDayOfWeek = startDay.getDay()

    const heatmapMap = new Map<string, number>()
    for (const row of data?.logHeatmap ?? []) {
      heatmapMap.set(row.date, row.count)
    }

    const daysList: Array<{ dateStr: string; date: Date; count: number; isPlaceholder?: boolean }> = []
    for (let i = 0; i < startDayOfWeek; i++) {
      daysList.push({ dateStr: '', date: localToday, count: 0, isPlaceholder: true })
    }
    for (let i = 364; i >= 0; i--) {
      const d = new Date(localToday.getTime() - i * 24 * 60 * 60 * 1000)
      const str = dateKey(d)
      daysList.push({ dateStr: str, date: d, count: heatmapMap.get(str) || 0 })
    }

    const columns: typeof daysList[] = []
    for (let i = 0; i < daysList.length; i += 7) {
      columns.push(daysList.slice(i, i + 7))
    }

    const monthHeaders: { text: string; colIndex: number }[] = []
    let lastMonthIndex = -1
    columns.forEach((col, colIdx) => {
      const firstValidDay = col.find(d => !d.isPlaceholder)
      if (!firstValidDay) return
      const m = firstValidDay.date.getMonth()
      if (m !== lastMonthIndex) {
        if (monthHeaders.length === 0 || colIdx - monthHeaders[monthHeaders.length - 1].colIndex > 2) {
          monthHeaders.push({ text: MONTH_NAMES[m], colIndex: colIdx })
          lastMonthIndex = m
        }
      }
    })

    const rows = data?.logHeatmap ?? []
    const total = rows.reduce((a, d) => a + d.count, 0)
    const activeDays = rows.filter(d => d.count > 0).length
    const busiest = rows.reduce((a, d) => Math.max(a, d.count), 0)
    const streak = computeCurrentStreak(heatmapMap, localToday)

    return { columns, monthHeaders, total, activeDays, busiest, streak }
  }, [data?.logHeatmap])

  const mergedColumns = useMemo(
    () => mergeColumnCycleTimes(data?.columnTime ?? []),
    [data?.columnTime]
  )

  if (loading && !data) {
    return (
      <div className="analytics-page">
        <div className="analytics-inner">
          <div className="analytics-header">
            <div>
              <div className="skeleton" style={{ height: '24px', width: '140px', marginBottom: '8px' }} />
              <div className="skeleton" style={{ height: '14px', width: '240px', opacity: 0.6 }} />
            </div>
            <div className="skeleton" style={{ height: '34px', width: '180px', borderRadius: 'var(--radius-md)' }} />
          </div>

          <div className="analytics-kpi-grid">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="analytics-card analytics-kpi-card">
                <div className="skeleton" style={{ width: '38px', height: '38px', borderRadius: 'var(--radius-md)', flexShrink: 0 }} />
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div className="skeleton" style={{ width: '56px', height: '22px' }} />
                  <div className="skeleton" style={{ width: '110px', height: '12px', opacity: 0.6 }} />
                </div>
              </div>
            ))}
          </div>

          <div className="analytics-card">
            <div className="skeleton" style={{ width: '180px', height: '16px', marginBottom: '12px' }} />
            <div className="skeleton" style={{ width: '100%', height: '110px', borderRadius: 'var(--radius-md)', opacity: 0.45 }} />
          </div>

          <div className="analytics-charts-grid">
            <div className="analytics-card"><div className="skeleton" style={{ height: '190px', borderRadius: 'var(--radius-md)', opacity: 0.4 }} /></div>
            <div className="analytics-card"><div className="skeleton" style={{ height: '190px', borderRadius: 'var(--radius-md)', opacity: 0.4 }} /></div>
          </div>
        </div>
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="analytics-page">
        <div className="analytics-inner">
          <div className="analytics-card analytics-empty">
            <strong style={{ color: 'var(--color-error)' }}>Failed to load analytics data</strong>
            <span>{error || 'No database connection available.'}</span>
            <button type="button" className="analytics-cta-btn" onClick={() => void fetchData()}>
              <RefreshCw size={13} aria-hidden="true" />
              Try again
            </button>
          </div>
        </div>
      </div>
    )
  }

  const getCellStyles = (count: number): React.CSSProperties => {
    if (count === 0) return { backgroundColor: 'var(--color-surface-2)', opacity: 0.65 }
    if (count <= 1) return { backgroundColor: 'var(--color-secondary)', opacity: 0.3 }
    if (count <= 3) return { backgroundColor: 'var(--color-secondary)', opacity: 0.55 }
    if (count <= 6) return { backgroundColor: 'var(--color-secondary)', opacity: 0.8 }
    return { backgroundColor: 'var(--color-secondary)', opacity: 1 }
  }

  // Weekly completed items chart (full-width 580x190 coordinate space)
  const weeklyWidth = 580
  const weeklyHeight = 190
  const linePadding = { top: 22, right: 24, bottom: 32, left: 40 }
  const lineChartW = weeklyWidth - linePadding.left - linePadding.right
  const lineChartH = weeklyHeight - linePadding.top - linePadding.bottom

  const weeklyCompletedTotal = data.tasksCompletedWeekly.reduce((a, d) => a + d.count, 0)
  const weeklyPeak = data.tasksCompletedWeekly.reduce((a, d) => Math.max(a, d.count), 0)
  const maxWeeklyCount = Math.max(weeklyPeak, 4)

  const linePoints = data.tasksCompletedWeekly.map((d, i) => {
    const ratio = data.tasksCompletedWeekly.length === 1
      ? 0.5
      : i / (data.tasksCompletedWeekly.length - 1)
    const x = linePadding.left + ratio * lineChartW
    const y = linePadding.top + lineChartH - (d.count / maxWeeklyCount) * lineChartH
    return { x, y, week: d.week, count: d.count }
  })

  const pathD = linePoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
  const areaD = linePoints.length > 1
    ? `${pathD} L ${linePoints[linePoints.length - 1].x} ${linePadding.top + lineChartH} L ${linePoints[0].x} ${linePadding.top + lineChartH} Z`
    : ''

  // Column cycle time chart (full-width 580x190 coordinate space, deduplicated columns)
  const barWidth = 580
  const barHeight = 190
  const barPadding = { top: 26, right: 20, bottom: 32, left: 48 }
  const barChartW = barWidth - barPadding.left - barPadding.right
  const barChartH = barHeight - barPadding.top - barPadding.bottom

  const maxBarMs = Math.max(mergedColumns.reduce((a, d) => Math.max(a, d.avgMs), 0), 1)
  const renderBarW = Math.min(44, Math.max(18, barChartW / Math.max(1, mergedColumns.length) - 22))

  const totalTagUses = data.mostUsedTags.reduce((acc, t) => acc + t.count, 0)
  const totalActivityMins = data.activityAllocation.reduce((acc, a) => acc + a.durationMins, 0)

  const positionTooltip = (target: Element, yOffset: number) => {
    const rect = target.getBoundingClientRect()
    const cardRect = target.closest('.analytics-card')?.getBoundingClientRect()
    if (!cardRect) return { x: 0, y: 0 }
    const rawX = rect.left - cardRect.left + rect.width / 2
    const clampedX = Math.max(68, Math.min(cardRect.width - 68, rawX))
    return { x: clampedX, y: Math.max(8, rect.top - cardRect.top - yOffset) }
  }

  const renderTimelineView = (): React.JSX.Element => {
    if (timelineLoading && !timelineData) {
      return (
        <LoadingRegion label="Loading activity timeline" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <div className="skeleton" style={{ height: '36px', width: '240px', borderRadius: 'var(--radius-md)' }} />
          <div className="skeleton" style={{ height: '110px', borderRadius: 'var(--radius-lg)' }} />
          <div className="skeleton" style={{ height: '240px', borderRadius: 'var(--radius-lg)' }} />
        </LoadingRegion>
      )
    }

    const totalHoursStr = timelineData ? formatMsToHoursAndMins(timelineData.totalDurationMs) : '0m'

    return (
      <div className="col-lg">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <div className="analytics-segmented" role="group" aria-label="Activity date range">
            {([
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: 'week', label: 'Last 7 Days' }
            ] as const).map(range => (
              <button
                key={range.id}
                type="button"
                className="analytics-seg-btn"
                aria-pressed={timelineRange === range.id}
                onClick={() => setTimelineRange(range.id)}
              >
                {range.label}
              </button>
            ))}
          </div>
          {timelineData && timelineData.totalDurationMs > 0 && (
            <span className="analytics-pill-stat">
              {plural(timelineData.byProcess.length, 'app', 'apps')} tracked
            </span>
          )}
        </div>

        {timelineLoading ? (
          <LoadingRegion label="Loading the timeline" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div className="skeleton" style={{ height: '110px', borderRadius: 'var(--radius-lg)' }} />
            <div className="skeleton" style={{ height: '240px', borderRadius: 'var(--radius-lg)' }} />
          </LoadingRegion>
        ) : !timelineData || timelineData.totalDurationMs === 0 ? (
          <div className="analytics-card analytics-empty" style={{ minHeight: '220px' }}>
            <Clock size={26} style={{ color: 'var(--color-text-faint)' }} aria-hidden="true" />
            <strong style={{ color: 'var(--color-text-base)', fontSize: 'var(--text-sm)' }}>No Activity Tracked</strong>
            <span style={{ maxWidth: '360px' }}>
              No window focus logs found for this workspace and range. Enable the{' '}
              <strong style={{ color: 'var(--color-text-base)' }}>Passive Activity Tracker</strong> in Settings under Features to record app time automatically.
            </span>
            <button type="button" className="analytics-cta-btn" onClick={() => setView('settings')}>
              <Settings size={13} aria-hidden="true" />
              Open Settings
            </button>
          </div>
        ) : (
          <div className="analytics-charts-grid">
            <div className="col-lg">
              <div className="analytics-card analytics-kpi-card">
                <div className="analytics-kpi-icon">
                  <Hourglass size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="analytics-kpi-value">{totalHoursStr}</div>
                  <div className="analytics-kpi-label">Total Tracked Time</div>
                </div>
              </div>

              <div className="analytics-card col-lg">
                <div className="analytics-card-head" style={{ marginBottom: 0 }}>
                  <h3 className="analytics-card-title">
                    <BarChart3 size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                    Process Share
                  </h3>
                  <span className="analytics-card-meta">{totalHoursStr}</span>
                </div>
                <div className="col-md">
                  {timelineData.byProcess.map((proc, idx) => {
                    const percentage = timelineData.totalDurationMs > 0 ? (proc.durationMs / timelineData.totalDurationMs) * 100 : 0
                    const barColor = ALLOCATION_COLORS[idx % ALLOCATION_COLORS.length]
                    return (
                      <div key={proc.processName} className="col-4px">
                        <div className="row-caption-xs">
                          <span style={{ fontWeight: 'var(--weight-medium)', textTransform: 'capitalize' }}>{proc.processName}</span>
                          <span className="text-muted analytics-tabular">{formatMsToHoursAndMins(proc.durationMs)} ({percentage.toFixed(0)}%)</span>
                        </div>
                        <div className="analytics-progress-track">
                          <div className="analytics-progress-fill" style={{ width: `${percentage}%`, background: barColor }} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>

            <div className="analytics-card col-lg">
              <div className="analytics-card-head" style={{ marginBottom: 0 }}>
                <h3 className="analytics-card-title">
                  <Activity size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                  Top Active Windows
                </h3>
                <span className="analytics-card-meta">{timelineData.byTitle.length} recorded</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', overflowY: 'auto', maxHeight: '340px', paddingRight: '2px' }}>
                {timelineData.byTitle.map((title, idx) => {
                  const percentage = timelineData.totalDurationMs > 0 ? (title.durationMs / timelineData.totalDurationMs) * 100 : 0
                  return (
                    <div key={`${title.processName}-${idx}`} className="analytics-window-row">
                      <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', gap: '2px' }}>
                        <span style={{ color: 'var(--color-text-base)', fontWeight: 'var(--weight-medium)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={title.windowTitle}>
                          {title.windowTitle || 'Untitled Window'}
                        </span>
                        <span style={{ color: 'var(--color-text-faint)', fontSize: 'var(--text-2xs)', textTransform: 'uppercase' }}>
                          {title.processName}
                        </span>
                      </div>
                      <div style={{ flexShrink: 0, textAlign: 'right' }} className="analytics-tabular">
                        <div style={{ color: 'var(--color-secondary)', fontWeight: 'var(--weight-semibold)' }}>
                          {formatMsToHoursAndMins(title.durationMs)}
                        </div>
                        <div className="text-nano-faint">
                          {percentage.toFixed(1)}%
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  const renderInsightsView = (): React.JSX.Element => {
    const capTotal = Math.max(insightsData?.workingHoursTotal || 0, (insightsData?.meetingHours || 0) + (insightsData?.focusHours || 0), 1)
    const mtgPct = insightsData ? Math.min(100, (insightsData.meetingHours / capTotal) * 100) : 0
    const focusPct = insightsData ? Math.min(100 - mtgPct, (insightsData.focusHours / capTotal) * 100) : 0
    const openPct = Math.max(0, 100 - mtgPct - focusPct)

    return (
      <div className="col-lg">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          <div className="text-sm-semibold">{insightsData?.rangeLabel ?? 'Time Insights'}</div>
          <div className="analytics-segmented" role="group" aria-label="Time insights period">
            {([
              { id: 'week', label: 'Visible Week' },
              { id: 'month', label: 'Visible Month' }
            ] as const).map(r => (
              <button
                key={r.id}
                type="button"
                className="analytics-seg-btn"
                aria-pressed={insightsRange === r.id}
                onClick={() => setInsightsRange(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {insightsLoading || !insightsData ? (
          <LoadingRegion label="Computing calendar insights" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div className="analytics-kpi-grid">
              {[1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: '78px', borderRadius: 'var(--radius-lg)' }} />)}
            </div>
            <div className="skeleton" style={{ height: '160px', borderRadius: 'var(--radius-lg)' }} />
          </LoadingRegion>
        ) : (
          <>
            <div className="analytics-kpi-grid">
              <div className="analytics-card analytics-kpi-card">
                <div className="analytics-kpi-icon" data-tone="info">
                  <Clock size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="analytics-kpi-value">{insightsData.meetingHours}h</div>
                  <div className="analytics-kpi-label">
                    Meetings ({insightsData.oneOnOneHours}h 1:1 · {insightsData.groupMeetingHours}h group)
                  </div>
                </div>
              </div>

              <div className="analytics-card analytics-kpi-card">
                <div className="analytics-kpi-icon">
                  <Flame size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="analytics-kpi-value">{insightsData.focusHours}h</div>
                  <div className="analytics-kpi-label">Focus Time</div>
                </div>
              </div>

              <div className="analytics-card analytics-kpi-card">
                <div className="analytics-kpi-icon" data-tone="success">
                  <Hourglass size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="analytics-kpi-value">{insightsData.unscheduledHours}h</div>
                  <div className="analytics-kpi-label">Unscheduled ({insightsData.workingHoursTotal}h work cap)</div>
                </div>
              </div>
            </div>

            <div className="analytics-card">
              <div className="analytics-card-head">
                <h3 className="analytics-card-title">
                  <PieChart size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                  Schedule Capacity Balance
                </h3>
                <span className="analytics-card-meta">{insightsData.workingHoursTotal}h work cap</span>
              </div>
              <div className="analytics-capacity-bar" role="img" aria-label={`Meetings ${insightsData.meetingHours}h, Focus ${insightsData.focusHours}h, Unscheduled ${insightsData.unscheduledHours}h`}>
                {mtgPct > 0 && <div style={{ width: `${mtgPct}%`, background: 'var(--color-info, #0ea5e9)' }} />}
                {focusPct > 0 && <div style={{ width: `${focusPct}%`, background: 'var(--color-secondary)' }} />}
                {openPct > 0 && <div style={{ width: `${openPct}%`, background: 'var(--color-surface-offset)' }} />}
              </div>
              <div className="analytics-capacity-legend">
                <span className="analytics-legend-item">
                  <span className="analytics-legend-dot" style={{ background: 'var(--color-info, #0ea5e9)' }} aria-hidden="true" />
                  Meetings: <strong style={{ color: 'var(--color-text-base)' }}>{insightsData.meetingHours}h</strong>
                </span>
                <span className="analytics-legend-item">
                  <span className="analytics-legend-dot" style={{ background: 'var(--color-secondary)' }} aria-hidden="true" />
                  Focus Time: <strong style={{ color: 'var(--color-text-base)' }}>{insightsData.focusHours}h</strong>
                </span>
                <span className="analytics-legend-item">
                  <span className="analytics-legend-dot" style={{ background: 'var(--color-surface-offset)' }} aria-hidden="true" />
                  Open Capacity: <strong style={{ color: 'var(--color-text-base)' }}>{insightsData.unscheduledHours}h</strong>
                </span>
              </div>
            </div>

            <div className="analytics-charts-grid">
              <div className="analytics-card col-lg">
                <div className="analytics-card-head" style={{ marginBottom: 0 }}>
                  <h3 className="analytics-card-title">
                    <Tag size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                    Hours by Color Label
                  </h3>
                </div>
                {insightsData.byColorLabel.length === 0 ? (
                  <div className="analytics-empty">
                    <span>No timed events in this period yet.</span>
                    <button type="button" className="analytics-cta-btn" onClick={() => setView('calendar')}>
                      <Calendar size={13} aria-hidden="true" />
                      Open Calendar
                    </button>
                  </div>
                ) : (
                  <div className="col-md">
                    {insightsData.byColorLabel.map(item => (
                      <div key={item.id} className="col-4px">
                        <div className="row-caption-xs">
                          <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'var(--weight-medium)' }}>
                            <span className="analytics-legend-dot" style={{ background: item.color }} aria-hidden="true" />
                            {item.name}
                          </span>
                          <span className="text-muted analytics-tabular">{item.hours}h ({item.pct}%)</span>
                        </div>
                        <div className="analytics-progress-track">
                          <div className="analytics-progress-fill" style={{ width: `${item.pct}%`, background: item.color }} />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="analytics-card col-lg">
                <div className="analytics-card-head" style={{ marginBottom: 0 }}>
                  <h3 className="analytics-card-title">
                    <Users size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                    Top Collaborators
                  </h3>
                </div>
                {insightsData.topCollaborators.length === 0 ? (
                  <div className="analytics-empty">
                    <span>Add guests to calendar events to track meeting time with collaborators.</span>
                  </div>
                ) : (
                  <div className="col-md">
                    {insightsData.topCollaborators.map(c => (
                      <div key={c.key} className="analytics-window-row">
                        <div>
                          <div style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--weight-semibold)' }}>{c.name}</div>
                          {c.email && <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-muted)' }}>{c.email}</div>}
                        </div>
                        <div style={{ textAlign: 'right', fontSize: 'var(--text-xs)' }} className="analytics-tabular">
                          <strong>{c.hours}h</strong> <span className="text-muted">({c.meetings} {c.meetings === 1 ? 'mtg' : 'mtgs'})</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    )
  }

  return (
    <div className="analytics-page">
      <div className="analytics-inner">
        <div className="analytics-header">
          <div>
            <h2 className="analytics-title">Analytics</h2>
            <div className="analytics-subtitle">
              <span>{effectiveContext ? 'Insights for' : 'Insights across'}</span>
              <span className="analytics-workspace-chip">
                {effectiveContext && (
                  <span
                    className="analytics-workspace-dot"
                    aria-hidden="true"
                    style={{ background: activeWsEntry?.color || 'var(--color-secondary)' }}
                  />
                )}
                <span>{effectiveContext ? workspaceDisplayName : 'All workspaces'}</span>
              </span>
            </div>
          </div>

          <div className="analytics-header-controls">
            {activeWorkspace !== 'all' && (
              <div className="analytics-segmented" role="group" aria-label="Workspace scope">
                <button
                  type="button"
                  className="analytics-seg-btn"
                  aria-pressed={!scopeAll}
                  onClick={() => setScopeAll(false)}
                >
                  This Workspace
                </button>
                <button
                  type="button"
                  className="analytics-seg-btn"
                  aria-pressed={scopeAll}
                  onClick={() => setScopeAll(true)}
                >
                  All Workspaces
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="analytics-refresh-btn"
            >
              <RefreshCw size={14} className={isRefreshing ? 'analytics-spin' : undefined} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        <div className="analytics-segmented" role="group" aria-label="Analytics sections">
          {([
            { id: 'focus', label: 'Focus Sessions', icon: Flame },
            { id: 'timeline', label: 'Activity Timeline', icon: Activity },
            { id: 'insights', label: 'Time Insights', icon: PieChart }
          ] as const).map(tab => {
            const Icon = tab.icon
            return (
              <button
                key={tab.id}
                type="button"
                className="analytics-seg-btn"
                aria-pressed={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon size={14} aria-hidden="true" />
                {tab.label}
              </button>
            )
          })}
        </div>

        {activeTab === 'focus' ? (
          <>
            <div className="analytics-kpi-grid">
              <div className="analytics-card analytics-kpi-card">
                <div className="analytics-kpi-icon">
                  <Flame size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="analytics-kpi-value">{data.focusStats.totalSessions}</div>
                  <div className="analytics-kpi-label">Total Focus Sessions</div>
                </div>
              </div>

              <div className="analytics-card analytics-kpi-card">
                <div className="analytics-kpi-icon" data-tone="primary">
                  <Clock size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="analytics-kpi-value">{formatMinutes(data.focusStats.totalDurationMins)}</div>
                  <div className="analytics-kpi-label">Total Focus Time</div>
                </div>
              </div>

              <div className="analytics-card analytics-kpi-card">
                <div className="analytics-kpi-icon">
                  <Hourglass size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="analytics-kpi-value">{formatMinutes(data.focusStats.avgSessionMins)}</div>
                  <div className="analytics-kpi-label">Avg Focus Session</div>
                </div>
              </div>

              <div className="analytics-card analytics-kpi-card">
                <div className="analytics-kpi-icon" data-tone="success">
                  <CheckCircle2 size={18} aria-hidden="true" />
                </div>
                <div>
                  <div className="analytics-kpi-value">{weeklyCompletedTotal}</div>
                  <div className="analytics-kpi-label">Completed (Last 8 Wks)</div>
                </div>
              </div>
            </div>

            {/* 365-day log heatmap */}
            <div className="analytics-card">
              <div className="analytics-card-head">
                <h3 className="analytics-card-title">
                  <Activity size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                  Log Activity Timeline
                </h3>
                <span className="analytics-card-meta">Past 365 Days</span>
              </div>

              <div className="analytics-heatmap-layout">
                <div style={{ minWidth: 0 }}>
                  <div className="analytics-heatmap-scroll">
                    <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                      <div style={{ display: 'flex', position: 'relative', height: '16px', marginLeft: '28px' }}>
                        {heatmapModel.monthHeaders.map((header, i) => (
                          <span
                            key={i}
                            style={{
                              position: 'absolute',
                              left: `${header.colIndex * 13}px`,
                              fontSize: 'var(--text-xs)',
                              color: 'var(--color-text-muted)',
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {header.text}
                          </span>
                        ))}
                      </div>

                      <div className="flex-4px">
                        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height: '89px', fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)', width: '24px', textAlign: 'right', paddingRight: '4px' }}>
                          <span>Sun</span>
                          <span>Tue</span>
                          <span>Thu</span>
                          <span>Sat</span>
                        </div>

                        <div className="flex-2px">
                          {heatmapModel.columns.map((column, colIdx) => (
                            <div key={colIdx} className="col-2px">
                              {column.map((day, rowIdx) => {
                                if (day.isPlaceholder) {
                                  return <div key={rowIdx} style={{ width: '11px', height: '11px' }} />
                                }
                                const showTip = (el: HTMLButtonElement) => {
                                  const pos = positionTooltip(el, 38)
                                  setHoveredHeatmapCell({ dateStr: day.dateStr, count: day.count, ...pos })
                                }
                                return (
                                  <button
                                    key={rowIdx}
                                    type="button"
                                    className="analytics-heatmap-cell"
                                    style={getCellStyles(day.count)}
                                    aria-label={`${plural(day.count, 'log', 'logs')} on ${day.dateStr}`}
                                    onMouseEnter={e => showTip(e.currentTarget)}
                                    onMouseLeave={() => setHoveredHeatmapCell(null)}
                                    onFocus={e => showTip(e.currentTarget)}
                                    onBlur={() => setHoveredHeatmapCell(null)}
                                  />
                                )
                              })}
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 'var(--space-1-5)', marginTop: 'var(--space-2)', fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                    <span>Less</span>
                    <div style={{ width: '11px', height: '11px', borderRadius: '2px', backgroundColor: 'var(--color-surface-2)' }} />
                    <div style={{ width: '11px', height: '11px', borderRadius: '2px', backgroundColor: 'var(--color-secondary)', opacity: 0.3 }} />
                    <div style={{ width: '11px', height: '11px', borderRadius: '2px', backgroundColor: 'var(--color-secondary)', opacity: 0.55 }} />
                    <div style={{ width: '11px', height: '11px', borderRadius: '2px', backgroundColor: 'var(--color-secondary)', opacity: 0.8 }} />
                    <div style={{ width: '11px', height: '11px', borderRadius: '2px', backgroundColor: 'var(--color-secondary)', opacity: 1 }} />
                    <span>More</span>
                  </div>
                </div>

                <div className="analytics-heatmap-stats">
                  {[
                    { label: 'Total logs', value: heatmapModel.total },
                    { label: 'Active days', value: heatmapModel.activeDays },
                    { label: 'Current streak', value: `${heatmapModel.streak}d` },
                    { label: 'Busiest day', value: heatmapModel.busiest }
                  ].map(s => (
                    <div key={s.label} className="analytics-mini-stat">
                      <div className="analytics-mini-stat-value">{s.value}</div>
                      <div className="analytics-mini-stat-label">{s.label}</div>
                    </div>
                  ))}
                </div>
              </div>

              {hoveredHeatmapCell && (
                <div
                  className="analytics-tooltip"
                  style={{ left: `${hoveredHeatmapCell.x}px`, top: `${hoveredHeatmapCell.y}px` }}
                >
                  <strong>{plural(hoveredHeatmapCell.count, 'log', 'logs')}</strong> on {hoveredHeatmapCell.dateStr}
                </div>
              )}
            </div>

            {/* Primary Charts */}
            <div className="analytics-charts-grid">
              {/* Weekly Finished Items */}
              <div className="analytics-card">
                <div className="analytics-card-head">
                  <h3 className="analytics-card-title">
                    <TrendingUp size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                    Weekly Finished Items
                  </h3>
                  {data.tasksCompletedWeekly.length > 0 && (
                    <span className="analytics-pill-stat">Peak {weeklyPeak}/wk</span>
                  )}
                </div>

                {data.tasksCompletedWeekly.length === 0 ? (
                  <div className="analytics-empty" style={{ minHeight: '180px' }}>
                    <span>No completed Kanban tasks recorded yet.</span>
                  </div>
                ) : (
                  <div className="analytics-svg-wrap">
                    <svg className="analytics-svg" viewBox={`0 0 ${weeklyWidth} ${weeklyHeight}`} role="img" aria-label="Weekly finished items trend">
                      <defs>
                        <linearGradient id="weekly-grad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--color-secondary)" stopOpacity="0.24" />
                          <stop offset="100%" stopColor="var(--color-secondary)" stopOpacity="0.0" />
                        </linearGradient>
                      </defs>

                      {[0, 0.25, 0.5, 0.75, 1].map((r, i) => {
                        const y = linePadding.top + r * lineChartH
                        const value = Math.round(maxWeeklyCount * (1 - r))
                        return (
                          <g key={i}>
                            <line
                              x1={linePadding.left}
                              y1={y}
                              x2={weeklyWidth - linePadding.right}
                              y2={y}
                              stroke="var(--color-surface-offset)"
                              strokeWidth="1"
                              strokeDasharray={r === 1 ? undefined : '3 3'}
                            />
                            <text x={linePadding.left - 8} y={y + 4} textAnchor="end" className="analytics-axis-text">
                              {value}
                            </text>
                          </g>
                        )
                      })}

                      {areaD && <path d={areaD} fill="url(#weekly-grad)" />}
                      {pathD && (
                        <path
                          d={pathD}
                          fill="none"
                          stroke="var(--color-secondary)"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}

                      {linePoints.map((p, i) => {
                        const showTip = (el: SVGCircleElement) => {
                          const pos = positionTooltip(el, 38)
                          setHoveredLinePoint({ week: p.week, count: p.count, ...pos })
                        }
                        return (
                          <g key={p.week}>
                            <circle
                              cx={p.x}
                              cy={p.y}
                              r="16"
                              fill="transparent"
                              className="analytics-line-hit clickable"
                              tabIndex={0}
                              aria-label={`${plural(p.count, 'item', 'items')} completed in ${p.week}`}
                              onMouseEnter={e => showTip(e.currentTarget)}
                              onMouseLeave={() => setHoveredLinePoint(null)}
                              onFocus={e => showTip(e.currentTarget)}
                              onBlur={() => setHoveredLinePoint(null)}
                            />
                            <circle
                              cx={p.x}
                              cy={p.y}
                              r="4.5"
                              fill="var(--color-surface-1)"
                              stroke="var(--color-secondary)"
                              strokeWidth="2.5"
                              className="analytics-line-dot"
                              style={{ pointerEvents: 'none' }}
                            />
                            <text
                              x={p.x}
                              y={p.y - 10}
                              textAnchor="middle"
                              className="analytics-bar-val"
                              style={{ pointerEvents: 'none' }}
                            >
                              {p.count}
                            </text>
                            {(() => {
                              const currentYear = p.week.substring(0, 4)
                              const prevYear = i > 0 ? linePoints[i - 1].week.substring(0, 4) : null
                              const showYear = i === 0 || (prevYear && currentYear !== prevYear)
                              const label = showYear ? p.week : p.week.substring(5)
                              return (
                                <text x={p.x} y={weeklyHeight - 8} textAnchor="middle" className="analytics-bar-label">
                                  {label}
                                </text>
                              )
                            })()}
                          </g>
                        )
                      })}
                    </svg>

                    {hoveredLinePoint && (
                      <div
                        className="analytics-tooltip"
                        style={{ left: `${hoveredLinePoint.x}px`, top: `${hoveredLinePoint.y}px` }}
                      >
                        <strong>{plural(hoveredLinePoint.count, 'item', 'items')}</strong> ({hoveredLinePoint.week})
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Average Column Duration (Cycle Time) */}
              <div className="analytics-card">
                <div className="analytics-card-head">
                  <h3 className="analytics-card-title">
                    <Clock size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                    Average Column Duration (Cycle Time)
                  </h3>
                  {mergedColumns.length > 0 && (
                    <span className="analytics-pill-stat">{plural(mergedColumns.length, 'column', 'columns')}</span>
                  )}
                </div>

                {mergedColumns.length === 0 ? (
                  <div className="analytics-empty" style={{ minHeight: '180px' }}>
                    <span>No Kanban cycle time data recorded.</span>
                  </div>
                ) : (
                  <div className="analytics-svg-wrap">
                    <svg className="analytics-svg" viewBox={`0 0 ${barWidth} ${barHeight}`} role="img" aria-label="Average duration per column">
                      {[0, 0.25, 0.5, 0.75, 1].map((r, i) => {
                        const y = barPadding.top + r * barChartH
                        const value = formatDuration(maxBarMs * (1 - r))
                        return (
                          <g key={i}>
                            <line
                              x1={barPadding.left}
                              y1={y}
                              x2={barWidth - barPadding.right}
                              y2={y}
                              stroke="var(--color-surface-offset)"
                              strokeWidth="1"
                              strokeDasharray={r === 1 ? undefined : '3 3'}
                            />
                            <text x={barPadding.left - 8} y={y + 4} textAnchor="end" className="analytics-axis-text">
                              {value}
                            </text>
                          </g>
                        )
                      })}

                      {mergedColumns.map((d, i) => {
                        const colSpacing = barChartW / mergedColumns.length
                        const x = barPadding.left + i * colSpacing + (colSpacing - renderBarW) / 2
                        const barH = Math.max((d.avgMs / maxBarMs) * barChartH, 4)
                        const y = barPadding.top + barChartH - barH
                        const durText = formatDuration(d.avgMs)
                        const showTip = (el: SVGRectElement) => {
                          const pos = positionTooltip(el, 38)
                          setHoveredBar({ label: d.label, avgMs: d.avgMs, count: d.count, ...pos })
                        }
                        return (
                          <g key={d.label}>
                            <rect
                              x={x}
                              y={y}
                              width={renderBarW}
                              height={barH}
                              rx="4"
                              fill="var(--color-secondary)"
                              fillOpacity={i === 0 ? 1 : 0.78}
                              className="analytics-bar-rect"
                              tabIndex={0}
                              aria-label={`${d.label}: ${durText} average across ${plural(d.count, 'item', 'items')}`}
                              onMouseEnter={e => showTip(e.currentTarget)}
                              onMouseLeave={() => setHoveredBar(null)}
                              onFocus={e => showTip(e.currentTarget)}
                              onBlur={() => setHoveredBar(null)}
                            />
                            <text
                              x={x + renderBarW / 2}
                              y={Math.max(12, y - 6)}
                              textAnchor="middle"
                              className="analytics-bar-val"
                            >
                              {durText}
                            </text>
                            <text
                              x={x + renderBarW / 2}
                              y={barHeight - 8}
                              textAnchor="middle"
                              className="analytics-bar-label"
                            >
                              {d.label}
                            </text>
                          </g>
                        )
                      })}
                    </svg>

                    {hoveredBar && (
                      <div
                        className="analytics-tooltip"
                        style={{ left: `${hoveredBar.x}px`, top: `${hoveredBar.y}px` }}
                      >
                        <strong>{formatDuration(hoveredBar.avgMs)}</strong> avg in {hoveredBar.label} ({plural(hoveredBar.count, 'item', 'items')})
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Bottom 3-column insight cards */}
            <div className="analytics-bottom-grid">
              {/* Context Focus Allocation */}
              <div className="analytics-card col-lg">
                <div className="analytics-card-head" style={{ marginBottom: 0 }}>
                  <h3 className="analytics-card-title">
                    <BarChart3 size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                    Context Focus Allocation (Past 7 Days)
                  </h3>
                </div>

                {data.activityAllocation.length === 0 ? (
                  <div className="analytics-empty">
                    <span>No activity logs recorded yet. Enable the Passive Activity Tracker in settings.</span>
                    <button type="button" className="analytics-cta-btn" onClick={() => setView('settings')}>
                      <Settings size={13} aria-hidden="true" />
                      Open Tracker Settings
                    </button>
                  </div>
                ) : (
                  <div className="col-md">
                    {data.activityAllocation.map((act, i) => {
                      const percentage = totalActivityMins > 0 ? (act.durationMins / totalActivityMins) * 100 : 0
                      const barColor = ALLOCATION_COLORS[i % ALLOCATION_COLORS.length]
                      const label = act.context.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase())
                      return (
                        <div key={act.context} className="col-4px">
                          <div className="row-caption-xs">
                            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'var(--weight-medium)' }}>
                              <span className="analytics-legend-dot" style={{ background: barColor }} aria-hidden="true" />
                              {label}
                            </span>
                            <span className="text-muted analytics-tabular">{formatMinutes(act.durationMins)} ({percentage.toFixed(0)}%)</span>
                          </div>
                          <div className="analytics-progress-track">
                            <div className="analytics-progress-fill" style={{ width: `${percentage}%`, background: barColor }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Tag Usage Share */}
              <div className="analytics-card col-lg">
                <div className="analytics-card-head" style={{ marginBottom: 0 }}>
                  <h3 className="analytics-card-title">
                    <Tag size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                    Tag Usage Share
                  </h3>
                  {data.mostUsedTags.length > 0 && (
                    <span className="analytics-pill-stat">{plural(totalTagUses, 'tag use', 'tag uses')}</span>
                  )}
                </div>

                {data.mostUsedTags.length === 0 ? (
                  <div className="analytics-empty">
                    <span>No tag references found. Add tags to tasks or cards to see breakdown here.</span>
                  </div>
                ) : (
                  <div className="col-md">
                    {data.mostUsedTags.map(tag => {
                      const percentage = totalTagUses > 0 ? (tag.count / totalTagUses) * 100 : 0
                      return (
                        <div key={tag.name} className="col-4px">
                          <div className="row-caption-xs">
                            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontWeight: 'var(--weight-medium)' }}>
                              <span className="analytics-legend-dot" style={{ background: tag.color }} aria-hidden="true" />
                              {tag.name}
                            </span>
                            <span className="text-muted analytics-tabular">
                              {plural(tag.count, 'use', 'uses')} ({percentage.toFixed(0)}%)
                            </span>
                          </div>
                          <div className="analytics-progress-track">
                            <div className="analytics-progress-fill" style={{ width: `${percentage}%`, background: tag.color }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Focus Retrospective Log */}
              <div className="analytics-card col-lg">
                <div className="analytics-card-head" style={{ marginBottom: 0 }}>
                  <h3 className="analytics-card-title">
                    <Flame size={15} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                    Focus Retrospective Log
                  </h3>
                </div>

                {data.recentFocusSessions.length === 0 ? (
                  <div className="analytics-empty">
                    <span>No focus session records found yet.</span>
                    <button type="button" className="analytics-cta-btn" onClick={() => setView('focus')}>
                      <Play size={13} aria-hidden="true" />
                      Start Focus Session
                    </button>
                  </div>
                ) : (
                  <div className="analytics-retro-list">
                    {data.recentFocusSessions.map((session, i) => (
                      <div key={`${session.completedAt}-${i}`} className="analytics-retro-item">
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 'var(--text-xs)' }}>
                          <span style={{ color: 'var(--color-text-base)', fontWeight: 'var(--weight-semibold)' }} className="analytics-tabular">
                            {formatMinutes(session.durationMinutes)} session
                          </span>
                          <span className="text-micro-faint analytics-tabular">
                            {formatDate(session.completedAt)}
                          </span>
                        </div>
                        {session.context && (
                          <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-secondary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                            Workspace: {session.context}
                          </div>
                        )}
                        {session.notes && (
                          <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', fontStyle: 'italic' }}>
                            &ldquo;{session.notes}&rdquo;
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        ) : activeTab === 'timeline' ? (
          renderTimelineView()
        ) : (
          renderInsightsView()
        )}
      </div>
    </div>
  )
}
