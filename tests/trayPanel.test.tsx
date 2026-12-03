// @vitest-environment jsdom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import TrayPanel from '../src/renderer/src/components/TrayPanel'
import { DEFAULT_STARTUP_SETTINGS, type StartupSettings } from '../src/shared/startupSettings'

let dataChangedCb: (() => void) | null = null
let startupChangedCb: ((s: StartupSettings) => void) | null = null

const mockSummary = vi.fn()
const mockGetStartup = vi.fn()
const mockSetStartup = vi.fn()
const mockAction = vi.fn()
const mockResize = vi.fn()

vi.mock('../src/renderer/src/lib/themeBoot', () => ({
  applyStoredTheme: vi.fn(),
  watchTheme: vi.fn(() => () => {})
}))

vi.mock('../src/renderer/src/data/tray', () => ({
  summary: () => mockSummary(),
  getStartup: () => mockGetStartup(),
  setStartup: (s: StartupSettings) => mockSetStartup(s),
  action: (a: string) => mockAction(a),
  resize: (h: number) => mockResize(h),
  onStartupChanged: (cb: (s: StartupSettings) => void) => {
    startupChangedCb = cb
    return () => { startupChangedCb = null }
  }
}))

vi.mock('../src/renderer/src/data/mcp', () => ({
  onDataChanged: (cb: () => void) => {
    dataChangedCb = cb
    return () => { dataChangedCb = null }
  }
}))

function setDocumentHidden(hidden: boolean): void {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
}

beforeEach(() => {
  vi.clearAllMocks()
  dataChangedCb = null
  startupChangedCb = null
  setDocumentHidden(false)
  mockSummary.mockResolvedValue({
    context: 'RealityMender',
    contextColor: '#e02424',
    captureShortcut: 'Ctrl+Alt+K',
    overdue: 8,
    dueToday: 1,
    open: 74,
    renewalsSoon: 2
  })
  mockGetStartup.mockResolvedValue({ ...DEFAULT_STARTUP_SETTINGS, showTrayIcon: true })
  mockSetStartup.mockImplementation(async (next: StartupSettings) => next)
  mockAction.mockResolvedValue({ ok: true })
  mockResize.mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
  setDocumentHidden(false)
})

describe('TrayPanel UI/UX and performance', () => {
  it('renders workspace pill, semantic clickable stats, shortcut pill, and renewal badge', async () => {
    render(<TrayPanel />)

    await waitFor(() => expect(screen.getByText('RealityMender')).toBeTruthy())
    expect(screen.getByText('Ctrl+Alt+K')).toBeTruthy()
    expect(screen.getByText('Renewals need review')).toBeTruthy()

    const overdueBtn = screen.getByRole('button', { name: '8 Overdue — open Backlog' })
    const todayBtn = screen.getByRole('button', { name: '1 Today — open Backlog' })
    const openBtn = screen.getByRole('button', { name: '74 Open — open Backlog' })

    expect(overdueBtn.getAttribute('data-tone')).toBe('error')
    expect(overdueBtn.getAttribute('data-alert')).toBe('true')
    expect(todayBtn.getAttribute('data-tone')).toBe('accent')
    expect(openBtn.getAttribute('data-tone')).toBe('base')

    fireEvent.click(overdueBtn)
    expect(mockAction).toHaveBeenCalledWith('backlog')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(mockAction).toHaveBeenCalledWith('close')
  })

  it('skips data-changed reloads while hidden and catches up on wake', async () => {
    render(<TrayPanel />)
    await waitFor(() => expect(mockSummary).toHaveBeenCalledTimes(1))

    setDocumentHidden(true)
    dataChangedCb?.()
    dataChangedCb?.()
    expect(mockSummary).toHaveBeenCalledTimes(1)

    setDocumentHidden(false)
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(mockSummary).toHaveBeenCalledTimes(2))
  })

  it('toggles a startup option once when clicking the row or the switch', async () => {
    render(<TrayPanel />)
    await waitFor(() => expect(mockGetStartup).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByText('Start with Windows'))
    await waitFor(() => expect(mockSetStartup).toHaveBeenCalledTimes(1))
    expect(mockSetStartup).toHaveBeenLastCalledWith(expect.objectContaining({ openAtLogin: true }))

    startupChangedCb?.({ ...DEFAULT_STARTUP_SETTINGS, openAtLogin: true, showTrayIcon: true })
    const toggleBtn = screen.getByRole('switch', { name: 'Start with Windows' })
    fireEvent.click(toggleBtn)
    await waitFor(() => expect(mockSetStartup).toHaveBeenCalledTimes(2))
    expect(mockSetStartup).toHaveBeenLastCalledWith(expect.objectContaining({ openAtLogin: false }))
  })
})
