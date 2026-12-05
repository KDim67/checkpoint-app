// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { CalendarEntry, CalendarQuery } from '../src/shared/calendar'

const mockState = vi.hoisted(() => ({
  entries: [] as CalendarEntry[],
  updatedItems: [] as Array<{ id: string; patch: Record<string, unknown> }>,
  deletedIds: [] as string[],
  savedSettings: new Map<string, unknown>()
}))

vi.mock('../src/renderer/src/data/calendar', () => {
  const ok = <T,>(value: T) => ({ ok: true as const, value })
  return {
    entries: vi.fn(async (_q: CalendarQuery) => ok({ entries: [...mockState.entries], problems: [] })),
    move: vi.fn(async (id: string, due: number) => ok({ item: { id }, previous: due })),
    quickAdd: vi.fn(async (input: { title: string }) => ok({ id: 'new', title: input.title })),
    subscriptions: vi.fn(async () => ok([])),
    refresh: vi.fn(async () => ok(false)),
    onChanged: () => () => {}
  }
})

vi.mock('../src/renderer/src/data/items', () => ({
  readItems: vi.fn(async () => [
    {
      id: 'task-1',
      type: 'task',
      context: 'work',
      title: 'Architecture Review',
      body: '',
      status: 'open',
      priority: 1,
      position: 0,
      due_at: new Date().getTime(),
      metadata: '{}'
    }
  ]),
  updateItem: vi.fn(async (id: string, patch: Record<string, unknown>) => {
    mockState.updatedItems.push({ id, patch })
    return { id, ...patch }
  }),
  deleteItem: vi.fn(async (id: string) => {
    mockState.deletedIds.push(id)
    return true
  }),
  createItem: vi.fn(async (p: Record<string, unknown>) => ({ id: 'restored', ...p }))
}))

vi.mock('../src/renderer/src/lib/settings', () => ({
  getEnumSetting: vi.fn(async (_k: string, _allowed: string[], fallback: string) => fallback),
  getJsonSetting: vi.fn(async (k: string, fallback: unknown) => (mockState.savedSettings.has(k) ? mockState.savedSettings.get(k) : fallback)),
  getBoolSetting: vi.fn(async (_k: string, fallback: boolean) => fallback),
  setStringSetting: vi.fn(async (k: string, v: unknown) => { mockState.savedSettings.set(k, v) }),
  setJsonSetting: vi.fn(async (k: string, v: unknown) => { mockState.savedSettings.set(k, v) }),
  setBoolSetting: vi.fn(async (k: string, v: unknown) => { mockState.savedSettings.set(k, v) })
}))

vi.mock('../src/renderer/src/data/analytics', () => ({
  getAnalytics: vi.fn(async () => ({
    focusStats: { totalSessions: 2, totalDurationMins: 60, avgSessionMins: 30 },
    tasksCompletedWeekly: [],
    logHeatmap: [],
    mostUsedTags: [],
    columnTime: [],
    recentFocusSessions: [],
    activityAllocation: []
  }))
}))

vi.mock('../src/renderer/src/data/tracker', () => ({
  getActivityStats: vi.fn(async () => ({ totalDurationMs: 0, byProcess: [], byContext: [], byTitle: [] }))
}))

import CalendarView from '../src/renderer/src/components/CalendarView'
import AnalyticsView from '../src/renderer/src/components/AnalyticsView'
import { ToastProvider } from '../src/renderer/src/components/ui/Toast'
import { useAppStore } from '../src/renderer/src/store/appStore'
import { allDay, localDayOf } from '../src/shared/dueDate'

const today = localDayOf(Date.now())

const makeItemEntry = (over: Partial<CalendarEntry> = {}): CalendarEntry => ({
  id: 'item:task-1',
  layer: 'due',
  title: 'Architecture Review',
  start: allDay(today),
  end: null,
  allDay: true,
  days: 1,
  workspace: 'work',
  color: null,
  calendarId: 'work',
  movable: true,
  state: 'open',
  ref: { kind: 'item', id: 'task-1' },
  detail: 'Task',
  ...over
})

beforeEach(() => {
  mockState.entries = [makeItemEntry()]
  mockState.updatedItems = []
  mockState.deletedIds = []
  mockState.savedSettings.clear()
  useAppStore.setState({
    activeWorkspace: 'work',
    availableWorkspaces: ['work'],
    workspaceList: [{ slug: 'work', name: 'Work', color: '#10b981' }]
  })
})

afterEach(cleanup)

describe('Calendar Modules UI (Shortcuts, Trash, Sidebar, Search, Analytics Time Insights)', () => {
  it('supports y (Year), u (Custom), n/p navigation, and / search focus shortcuts', async () => {
    await act(async () => {
      render(<ToastProvider><CalendarView /></ToastProvider>)
    })

    await act(async () => { fireEvent.keyDown(window, { key: 'y' }) })
    expect(screen.getByRole('region', { name: `Year ${today.year}` })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(String(today.year))

    await act(async () => { fireEvent.keyDown(window, { key: 'n' }) })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(String(today.year + 1))

    await act(async () => { fireEvent.keyDown(window, { key: 'p' }) })
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(String(today.year))

    await act(async () => { fireEvent.keyDown(window, { key: 'u' }) })
    expect(screen.getByRole('grid', { name: '4 days' })).toBeTruthy()

    await act(async () => { fireEvent.keyDown(window, { key: '/' }) })
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Filter calendar' }))
  })

  it('soft-deletes focused item with Delete key, shows Undo toast, and lists in Trash modal', async () => {
    await act(async () => {
      render(<ToastProvider><CalendarView /></ToastProvider>)
    })

    const chip = screen.getByRole('button', { name: 'Architecture Review, Task' })
    chip.focus()

    await act(async () => { fireEvent.keyDown(chip, { key: 'Delete' }) })
    expect(mockState.updatedItems.some(u => u.id === 'task-1' && u.patch.status === 'archived')).toBe(true)
    expect(screen.getByRole('button', { name: 'Undo' })).toBeTruthy()

    const trashBtn = screen.getByRole('button', { name: /^Trash/ })
    await act(async () => { fireEvent.click(trashBtn) })
    const trashDialog = screen.getByRole('dialog', { name: 'Calendar Trash' })
    expect(within(trashDialog).getByText('Architecture Review')).toBeTruthy()

    await act(async () => { fireEvent.click(within(trashDialog).getByRole('button', { name: 'Restore' })) })
    expect(mockState.updatedItems.some(u => u.id === 'task-1' && u.patch.status === 'open')).toBe(true)
  })

  it('renders Time Insights tab in AnalyticsView', async () => {
    const start = new Date()
    start.setHours(10, 0, 0, 0)
    mockState.entries = [
      makeItemEntry({
        id: 'item:mtg',
        title: 'Design Sync',
        start: start.getTime(),
        end: start.getTime() + 3_600_000,
        allDay: false,
        colorLabel: { id: 'meeting', name: 'Meeting', color: '#0ea5e9' },
        guests: [{ name: 'Maya Lin', email: 'maya@studio.dev', rsvp: 'yes' }]
      })
    ]

    await act(async () => {
      render(<AnalyticsView />)
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Time Insights' }))
    })

    expect(screen.getByText('Hours by Color Label')).toBeTruthy()
    expect(screen.getByText('Top Collaborators')).toBeTruthy()
    expect(screen.getByText('Maya Lin')).toBeTruthy()
  })
})
