import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Wordmark } from './ui/Logo'
import { getStringSetting } from '../lib/settings'
import { readWorkspaceList } from '../lib/workspaceList'
import { readItems, latestItem } from '../data/items'
import * as mcpApi from '../data/mcp'
import { useVisibleInterval } from '../lib/useVisibleInterval'

interface WidgetData {
  workspaceName: string
  workspaceColor: string
  totalCount: number
  doneCount: number
  inProgressCount: number
  openCount: number
  recentLog: string | null
  time: string
}

function formatTime(): string {
  return new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: true })
}

async function fetchWidgetData(): Promise<WidgetData> {
  try {
    const [activeSlug, workspaces] = await Promise.all([
      getStringSetting('active_context', 'default').then(v => v || 'default'),
      readWorkspaceList()
    ])
    const ws = workspaces.find(w => w.slug === activeSlug)
    const workspaceName = ws?.name || activeSlug
    const workspaceColor = ws?.color || 'var(--color-secondary)'

    const [taskRes, cardRes, latestLog] = await Promise.all([
      readItems(activeSlug, 'task'),
      readItems(activeSlug, 'card'),
      latestItem(activeSlug, 'log')
    ])

    const activeItems = [...taskRes, ...cardRes].filter(i => i.status !== 'archived')
    const doneCount = activeItems.filter(i => i.status === 'done').length
    const inProgressCount = activeItems.filter(i => i.status === 'in_progress').length
    const openCount = activeItems.filter(
      i => i.status === 'open' || i.status === 'backlog' || i.status === 'todo'
    ).length

    const rawLog = latestLog?.title?.trim() ?? null
    const recentLog = rawLog
      ? rawLog.length > 42
        ? `${rawLog.slice(0, 39)}…`
        : rawLog
      : null

    return {
      workspaceName,
      workspaceColor,
      totalCount: activeItems.length,
      doneCount,
      inProgressCount,
      openCount,
      recentLog,
      time: formatTime()
    }
  } catch (err) {
    console.error('Failed to fetch widget data:', err)
    return {
      workspaceName: 'Default',
      workspaceColor: 'var(--color-secondary)',
      totalCount: 0,
      doneCount: 0,
      inProgressCount: 0,
      openCount: 0,
      recentLog: null,
      time: formatTime()
    }
  }
}

export default function WidgetView(): React.JSX.Element {
  const [data, setData] = useState<WidgetData>({
    workspaceName: '',
    workspaceColor: 'var(--color-secondary)',
    totalCount: 0,
    doneCount: 0,
    inProgressCount: 0,
    openCount: 0,
    recentLog: null,
    time: formatTime()
  })
  const busyRef = useRef(false)
  const dirtyRef = useRef(false)

  const refresh = useCallback(async () => {
    if (busyRef.current) {
      dirtyRef.current = true
      return
    }
    busyRef.current = true
    dirtyRef.current = false
    try {
      setData(await fetchWidgetData())
    } finally {
      busyRef.current = false
      if (dirtyRef.current && !document.hidden) {
        dirtyRef.current = false
        void refresh()
      }
    }
  }, [])

  useEffect(() => {
    void refresh()
    const stopData = mcpApi.onDataChanged(() => {
      if (document.hidden) dirtyRef.current = true
      else void refresh()
    })
    const onVisible = (): void => {
      if (!document.hidden && dirtyRef.current) void refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopData()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [refresh])

  useVisibleInterval(() => { void refresh() }, 15000)

  const percentage = data.totalCount > 0 ? Math.round((data.doneCount / data.totalCount) * 100) : 0
  const radius = 19
  const circumference = 2 * Math.PI * radius
  const strokeDashoffset = circumference - (percentage / 100) * circumference

  return (
    <div className="widget-card" role="region" aria-label="Checkpoint desktop widget">
      <div className="widget-header">
        <div className="widget-brand">
          <Wordmark height={11} />
          {data.workspaceName && (
            <span className="widget-ws-pill" title={`Workspace: ${data.workspaceName}`}>
              <span className="widget-ws-dot" style={{ background: data.workspaceColor }} aria-hidden="true" />
              <span className="widget-ws-name">{data.workspaceName}</span>
            </span>
          )}
        </div>
        <span className="widget-clock">{data.time}</span>
      </div>

      <div className="widget-body">
        <div className="widget-ring-col">
          <div className="widget-ring-wrap">
            <svg width="48" height="48" viewBox="0 0 48 48" style={{ transform: 'rotate(-90deg)' }} aria-hidden="true">
              <circle
                cx="24"
                cy="24"
                r={radius}
                fill="transparent"
                stroke="var(--color-surface-offset)"
                strokeWidth="3.5"
              />
              <circle
                cx="24"
                cy="24"
                r={radius}
                fill="transparent"
                stroke="var(--color-secondary)"
                strokeWidth="3.5"
                strokeDasharray={circumference}
                strokeDashoffset={strokeDashoffset}
                strokeLinecap="round"
                style={{ transition: 'stroke-dashoffset 320ms cubic-bezier(0.2, 0.8, 0.2, 1)' }}
              />
            </svg>
            <span className="widget-ring-pct">{percentage}%</span>
          </div>
          <span className="widget-ring-caption">
            {data.doneCount}/{data.totalCount} done
          </span>
        </div>

        <div className="widget-info-col">
          <div className="widget-metrics">
            <div className="widget-metric">
              <span className="widget-metric-dot" style={{ background: 'var(--color-secondary)' }} aria-hidden="true" />
              <span className="widget-metric-val">{data.inProgressCount}</span>
              <span className="widget-metric-lbl">Active</span>
            </div>
            <div className="widget-metric">
              <span className="widget-metric-dot" style={{ background: 'var(--color-text-muted)' }} aria-hidden="true" />
              <span className="widget-metric-val">{data.openCount}</span>
              <span className="widget-metric-lbl">To Do</span>
            </div>
          </div>

          <div className="widget-log-box">
            <span className="widget-log-eyebrow">Latest Log</span>
            <span className="widget-log-text" data-empty={!data.recentLog ? 'true' : undefined}>
              {data.recentLog ?? 'No recent entries'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
