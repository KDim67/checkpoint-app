import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, CalendarClock, LayoutGrid, Power, Zap } from 'lucide-react'
import { ToggleSwitch } from './settings/SettingsSection'
import { Wordmark } from './ui/Logo'
import { applyStoredTheme, watchTheme } from '../lib/themeBoot'
import {
  DEFAULT_STARTUP_SETTINGS,
  STARTUP_OPTIONS,
  type StartupSettings
} from '../../../shared/startupSettings'
import * as trayApi from '../data/tray'
import * as mcpApi from '../data/mcp'

interface Summary {
  context: string
  contextColor?: string
  captureShortcut?: string
  overdue: number
  dueToday: number
  renewalsSoon: number
  open: number
}

const EMPTY_SUMMARY: Summary = {
  context: '',
  contextColor: '',
  captureShortcut: '',
  overdue: 0,
  dueToday: 0,
  open: 0,
  renewalsSoon: 0
}

// no "Show tray icon" here, turning it off would destroy this window
const TRAY_PANEL_OPTIONS = STARTUP_OPTIONS.filter(o => o.key !== 'showTrayIcon')

// Compact single-line hints tailored for the 304px tray width so words never orphan
const TRAY_COMPACT_HINTS: Partial<Record<keyof StartupSettings, string>> = {
  openAtLogin: 'Launch automatically on sign-in',
  startMinimised: 'Open straight to the system tray',
  closeToTray: 'Hide to tray instead of quitting'
}

interface StatButtonProps {
  value: number
  label: string
  tone: 'error' | 'accent' | 'base'
  onClick: () => void
}

function StatButton({ value, label, tone, onClick }: StatButtonProps): React.JSX.Element {
  const activeTone = value > 0 ? tone : undefined
  const isAlert = tone === 'error' && value > 0
  return (
    <button
      type="button"
      className="tray-stat"
      data-tone={activeTone}
      data-alert={isAlert ? 'true' : undefined}
      onClick={onClick}
      aria-label={`${value} ${label} — open Backlog`}
      title="Open Backlog"
    >
      <span className="tray-stat-value">{value}</span>
      <span className="tray-stat-label">{label}</span>
    </button>
  )
}

/** themed window, not a native menu; measures itself since font size grows it and a fixed height clipped Quit */
export default function TrayPanel(): React.JSX.Element {
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY)
  const [startup, setStartup] = useState<StartupSettings>(DEFAULT_STARTUP_SETTINGS)
  const [ready, setReady] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const lastHeightRef = useRef(0)
  const dirtyRef = useRef(false)
  const loadingRef = useRef(false)

  const load = useCallback(async () => {
    if (loadingRef.current) {
      dirtyRef.current = true
      return
    }
    loadingRef.current = true
    dirtyRef.current = false
    try {
      const [nextSummary, nextStartup] = await Promise.all([
        trayApi.summary(),
        trayApi.getStartup()
      ])
      setSummary(nextSummary)
      setStartup(nextStartup)
    } catch (err) {
      console.error('Failed to load the tray panel:', err)
    } finally {
      loadingRef.current = false
      setReady(true)
      if (dirtyRef.current && !document.hidden) {
        dirtyRef.current = false
        void load()
      }
    }
  }, [])

  useEffect(() => {
    applyStoredTheme()
    const stopWatching = watchTheme()
    void load()

    // Skip SQLite/IPC refreshes while hidden; mark dirty and catch up on next show/focus
    const handleDataChanged = (): void => {
      if (document.hidden) {
        dirtyRef.current = true
      } else {
        void load()
      }
    }
    const handleWake = (): void => {
      if (!document.hidden) void load()
    }
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        void trayApi.action('close')
      }
    }

    window.addEventListener('focus', handleWake)
    document.addEventListener('visibilitychange', handleWake)
    window.addEventListener('keydown', handleKeyDown)
    const stopData = mcpApi.onDataChanged(handleDataChanged)
    const stopStartup = trayApi.onStartupChanged(setStartup)

    return () => {
      stopWatching()
      stopData()
      stopStartup()
      window.removeEventListener('focus', handleWake)
      document.removeEventListener('visibilitychange', handleWake)
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [load])

  const syncHeight = useCallback(() => {
    const el = rootRef.current
    if (!el) return
    const height = Math.ceil(el.getBoundingClientRect().height)
    if (height > 0 && height !== lastHeightRef.current) {
      lastHeightRef.current = height
      trayApi.resize(height).catch(() => {})
    }
  }, [])

  // Measure after paint and whenever font size or renewal rows change height
  useLayoutEffect(() => {
    if (!ready) return
    syncHeight()
  }, [ready, startup, summary.renewalsSoon, syncHeight])

  useEffect(() => {
    const el = rootRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => syncHeight())
    ro.observe(el)
    return () => ro.disconnect()
  }, [syncHeight])

  const act = (action: string): void => { void trayApi.action(action) }

  const toggle = async (key: keyof StartupSettings): Promise<void> => {
    const next = { ...startup, [key]: !startup[key] }
    setStartup(next)
    // main reconciles (no tray icon forces the others off), trust its answer
    setStartup(await trayApi.setStartup(next))
  }

  return (
    <div ref={rootRef} className="tray-panel" role="dialog" aria-label="Checkpoint quick menu">
      <div className="tray-header">
        <Wordmark height={14} />
        {summary.context && (
          <span className="tray-workspace-pill" title={`Active workspace: ${summary.context}`}>
            <span
              className="tray-workspace-dot"
              aria-hidden="true"
              style={{ background: summary.contextColor || 'var(--color-secondary)' }}
            />
            <span className="tray-workspace-name">{summary.context}</span>
          </span>
        )}
      </div>

      <div className="tray-stats" role="group" aria-label="Task summary">
        <StatButton value={summary.overdue} label="Overdue" tone="error" onClick={() => act('backlog')} />
        <StatButton value={summary.dueToday} label="Today" tone="accent" onClick={() => act('backlog')} />
        <StatButton value={summary.open} label="Open" tone="base" onClick={() => act('backlog')} />
      </div>

      <div className="tray-actions">
        <button type="button" className="tray-action-btn" onClick={() => act('open')}>
          <LayoutGrid size={14} className="icon-muted no-shrink" aria-hidden="true" />
          <span className="tray-action-label">Open Checkpoint</span>
          <ArrowUpRight size={13} className="tray-action-chevron" aria-hidden="true" />
        </button>

        <button type="button" className="tray-action-btn" onClick={() => act('capture')}>
          <Zap size={14} className="icon-muted no-shrink" aria-hidden="true" />
          <span className="tray-action-label">Quick capture</span>
          {summary.captureShortcut && (
            <kbd className="tray-kbd">{summary.captureShortcut}</kbd>
          )}
        </button>

        {/* only when there is something to see, a standing zero would be noise */}
        {summary.renewalsSoon > 0 && (
          <button type="button" className="tray-action-btn" onClick={() => act('renewals')}>
            <CalendarClock size={14} className="icon-warning no-shrink" aria-hidden="true" />
            <span className="tray-action-label">
              {summary.renewalsSoon === 1 ? 'Renewal needs review' : 'Renewals need review'}
            </span>
            <span className="tray-renewal-badge">{summary.renewalsSoon}</span>
          </button>
        )}
      </div>

      <div className="tray-divider" />

      <div className="tray-startup">
        <span className="tray-section-label">Startup</span>

        {TRAY_PANEL_OPTIONS.map(({ key, label, hint, needsTray }) => {
          // these would strand the window without a tray icon, main refuses them
          const disabled = needsTray && !startup.showTrayIcon
          const compactHint = TRAY_COMPACT_HINTS[key] ?? hint
          return (
            <div
              key={key}
              className="tray-toggle-row"
              data-disabled={disabled ? 'true' : undefined}
              onClick={e => {
                if (disabled) return
                // Let ToggleSwitch handle its own click to avoid toggling twice
                if ((e.target as HTMLElement).closest('button')) return
                void toggle(key)
              }}
            >
              <div className="min-w-0">
                <div className="tray-toggle-title">{label}</div>
                <div className="tray-toggle-hint">{compactHint}</div>
              </div>
              <ToggleSwitch
                checked={startup[key]}
                onChange={() => { void toggle(key) }}
                disabled={disabled}
                label={label}
              />
            </div>
          )
        })}
      </div>

      <div className="tray-footer">
        <button
          type="button"
          className="tray-action-btn tray-action-btn--danger"
          onClick={() => act('quit')}
        >
          <Power size={14} className="no-shrink" aria-hidden="true" />
          <span className="tray-action-label">Quit Checkpoint</span>
        </button>
      </div>
    </div>
  )
}
