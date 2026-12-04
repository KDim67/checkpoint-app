// @vitest-environment jsdom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import AnalyticsView, { mergeColumnCycleTimes } from '../src/renderer/src/components/AnalyticsView'
import { useAppStore } from '../src/renderer/src/store/appStore'
import type { AnalyticsData } from '../src/shared/types'

const mockGetAnalytics = vi.fn()
const mockGetActivityStats = vi.fn()
const mockCalendarEntries = vi.fn()

vi.mock('../src/renderer/src/data/analytics', () => ({
  getAnalytics: (ctx: string | null) => mockGetAnalytics(ctx)
}))

vi.mock('../src/renderer/src/data/tracker', () => ({
  getActivityStats: (...args: unknown[]) => mockGetActivityStats(...args)
}))

vi.mock('../src/renderer/src/data/calendar', () => ({
  entries: (...args: unknown[]) => mockCalendarEntries(...args)
}))

vi.mock('../src/renderer/src/lib/settings', () => ({
  getJsonSetting: vi.fn(async (_key: string, fallback: unknown) => fallback),
  setStringSetting: vi.fn(async () => {})
}))

const sampleAnalytics: AnalyticsData = {
  focusStats: {
    totalSessions: 3,
    totalDurationMins: 85,
    avgSessionMins: 28
  },
  tasksCompletedWeekly: [
    { week: '2026-W34', count: 1 },
    { week: '2026-W35', count: 7 }
  ],
  logHeatmap: [],
  mostUsedTags: [
    { name: 'UX', color: '#ec4899', count: 1 },
    { name: 'design', color: '#10b981', count: 3 }
  ],
  columnTime: [
    { column: 'open', avgMs: 100 * 86_400_000, count: 1 },
    { column: 'backlog', avgMs: 20 * 86_400_000, count: 3 },
    { column: 'in_review', avgMs: 50 * 86_400_000, count: 2 }
  ],
  recentFocusSessions: [],
  activityAllocation: []
}

beforeEach(() => {
  vi.clearAllMocks()
  useAppStore.setState({
    activeWorkspace: 'realitymender',
    workspaceList: [{ slug: 'realitymender', name: 'RealityMender', color: '#e02424' }],
    activeView: 'analytics'
  })
  mockGetAnalytics.mockResolvedValue(sampleAnalytics)
  mockGetActivityStats.mockResolvedValue({
    totalDurationMs: 0,
    byProcess: [],
    byContext: [],
    byTitle: []
  })
  mockCalendarEntries.mockResolvedValue({ ok: true, value: { entries: [] } })
})

afterEach(() => {
  cleanup()
})

describe('mergeColumnCycleTimes', () => {
  it('merges legacy open and backlog statuses into a single weighted Backlog bar', () => {
    const merged = mergeColumnCycleTimes([
      { column: 'open', avgMs: 100, count: 1 },
      { column: 'backlog', avgMs: 20, count: 3 },
      { column: 'in_review', avgMs: 50, count: 2 }
    ])
    expect(merged.map(m => m.label)).toEqual(['In Review', 'Backlog'])
    const backlog = merged.find(m => m.label === 'Backlog')
    expect(backlog?.count).toBe(4)
    expect(backlog?.avgMs).toBe(40)
  })
})

describe('AnalyticsView polish', () => {
  it('renders deduplicated Backlog bar, proper pluralization, consistent KPI units, and workspace scope toggle', async () => {
    render(<AnalyticsView />)

    await waitFor(() => expect(screen.getByText('RealityMender')).toBeTruthy())
    expect(screen.getByText('1h 25m')).toBeTruthy()
    expect(screen.getByText('28m')).toBeTruthy()
    expect(screen.getByText('1 use (25%)')).toBeTruthy()
    expect(screen.getByText('3 uses (75%)')).toBeTruthy()

    // Backlog appears once, not twice
    expect(screen.getAllByText('Backlog')).toHaveLength(1)

    // Scope switch queries null (all workspaces)
    fireEvent.click(screen.getByRole('button', { name: 'All Workspaces' }))
    await waitFor(() => expect(mockGetAnalytics).toHaveBeenLastCalledWith(null))
  })

  it('provides working empty-state CTAs and clean markup in Activity Timeline', async () => {
    render(<AnalyticsView />)
    await waitFor(() => expect(screen.getByText('RealityMender')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: 'Start Focus Session' }))
    expect(useAppStore.getState().activeView).toBe('focus')

    useAppStore.setState({ activeView: 'analytics' })
    fireEvent.click(screen.getByRole('button', { name: 'Activity Timeline' }))
    await waitFor(() => expect(screen.getByText('No Activity Tracked')).toBeTruthy())

    // No raw markdown asterisks
    expect(document.body.textContent).not.toContain('**Passive Activity Tracker**')
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
    expect(useAppStore.getState().activeView).toBe('settings')
  })
})
