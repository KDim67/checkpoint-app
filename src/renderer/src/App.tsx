import React, { useState, useRef, useEffect, lazy, Suspense, useCallback } from 'react'
import { useAppStore, type ActiveView, type SettingsTab } from './store/appStore'
import { useAiEnabled } from './lib/useAiEnabled'
import { Sidebar } from './components/Sidebar'
import { ToastProvider } from './components/ui/Toast'
import ErrorBoundary from './components/ui/ErrorBoundary'
import { ConfirmProvider } from './components/ui/ConfirmDialog'
import { CollabProvider, useCollab } from './context/CollabContext'
import FocusTimerEngine from './components/focus/FocusTimerEngine'
import ProblemReporter from './components/ProblemReporter'
import { applyFontSize } from './lib/fontScale'
import { applyStoredTheme, watchTheme, injectCustomCss } from './lib/themeBoot'
import { DEFAULT_THEME, deriveThemeVars, buildCssVariablesString } from '../../shared/themePresets'
import Lightbox from './components/ui/Lightbox'
import UpdateIndicator from './components/ui/UpdateIndicator'
import { Wordmark } from './components/ui/Logo'
import { readViewFeatures, firstEnabledView, resolveStartView } from './lib/features'
import {
  getBoolSetting,
  getEnumSetting,
  getNumberSetting,
  getStringSetting,
  setBoolSetting,
  setNumberSetting,
  setStringSetting
} from './lib/settings'
import { createWorkspace, slugifyWorkspace, type WorkspaceEntry } from './lib/createWorkspace'

/** same palette as the workspace manager */
const ONBOARDING_COLORS = ['#1e45fc', '#cdf12b', '#10b981', '#f97316', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899']
import {
  loadBindings,
  defaultBindings,
  globalShortcutFor,
  isTypingTarget,
  type ShortcutBindings
} from './lib/shortcuts'
import { readWorkspaceList, writeWorkspaceList } from './lib/workspaceList'
import { getContexts } from './data/workspaces'
import * as appApi from './data/app'
import { useTitleBarColors } from './lib/titleBarColors'
import { ONBOARDING_SEEN_KEY } from './lib/firstRun'
import { useWhatsNew } from './lib/whatsNew'
import * as customizerApi from './data/customizer'
import * as mcpApi from './data/mcp'
import { onThemeUpdate } from './data/theme'
import { useCollabFollow } from './lib/useCollabFollow'
import CollabFollowBanner from './components/collab/CollabFollowBanner'
import CollabPrivateNotice from './components/collab/CollabPrivateNotice'
import CollabPresenceRoster from './components/collab/CollabPresenceRoster'
import { isSharedCollabView } from '../../shared/collabPrivacy'
import Presence from './components/ui/Presence'
import { withViewTransition } from './lib/viewTransition'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { usePresence } from './lib/presence'
import {
  AiStreamPanel, AnalyticsView, BacklogView, CalendarView, CheatsheetsView, ClipboardView, FocusView,
  GameDevView, GitPanel, ItemDetailPanel, KanbanView, LogView, NotesView, preloadScreensWhenIdle, RenewalsView,
  SettingsView, WallView, WorkspacesView
} from './components/screens'

const CommandPalette = lazy(() => import('./components/CommandPalette'))
const OnboardingTour = lazy(() => import('./components/OnboardingTour'))
const WhatsNewDialog = lazy(() => import('./components/WhatsNewDialog'))
const TrayPanel      = lazy(() => import('./components/TrayPanel'))
const WidgetView    = lazy(() => import('./components/WidgetView'))
const HudView       = lazy(() => import('./components/HudView'))

function ViewSkeleton() {
  return (
    <div style={{ padding: 'var(--space-6)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <div className="skeleton" style={{ height: '24px', width: '180px' }} />
      <div className="skeleton" style={{ height: '14px', width: '320px', opacity: 0.6 }} />
      <div className="col-mt">
        {[1,2,3,4,5].map(i => (
          <div key={i} className="skeleton" style={{ height: '52px', borderRadius: 'var(--radius-md)', opacity: 1 - i * 0.1 }} />
        ))}
      </div>
    </div>
  )
}

type ThemeMode = 'dark' | 'light' | 'custom'

function ThemeToggle() {
  const [mode, setMode] = React.useState<ThemeMode>(() => {
    if (document.documentElement.getAttribute('data-theme-custom') === 'true') {
      return 'custom'
    }
    const current = (document.documentElement.getAttribute('data-theme') as 'dark' | 'light') || 'dark'
    return current
  })

  // Follow external theme changes and engine state so the icon never goes stale
  React.useEffect(() => {
    let cancelled = false

    const checkMode = async () => {
      try {
        const engineEnabled = await customizerApi.getEngineState()
        const userThemeEl = document.getElementById('user-theme')
        const hasCustomCss = Boolean(
          userThemeEl && userThemeEl.textContent && userThemeEl.textContent.trim().length > 0
        )

        if (cancelled) return

        if (engineEnabled && hasCustomCss) {
          document.documentElement.setAttribute('data-theme-custom', 'true')
          setMode('custom')
        } else {
          document.documentElement.removeAttribute('data-theme-custom')
          const current = (document.documentElement.getAttribute('data-theme') as 'dark' | 'light') || 'dark'
          setMode(current)
        }
      } catch {
        if (!cancelled) {
          const current = (document.documentElement.getAttribute('data-theme') as 'dark' | 'light') || 'dark'
          setMode(current)
        }
      }
    }

    checkMode()

    const observer = new MutationObserver(() => {
      if (document.documentElement.getAttribute('data-theme-custom') === 'true') {
        setMode('custom')
      } else {
        const current = (document.documentElement.getAttribute('data-theme') as 'dark' | 'light') || 'dark'
        setMode(current)
      }
    })
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-theme-custom']
    })

    const handleThemeModeChanged = () => {
      checkMode()
    }
    window.addEventListener('theme-mode-changed', handleThemeModeChanged)
    window.addEventListener('customizer-engine-changed', handleThemeModeChanged)

    return () => {
      cancelled = true
      observer.disconnect()
      window.removeEventListener('theme-mode-changed', handleThemeModeChanged)
      window.removeEventListener('customizer-engine-changed', handleThemeModeChanged)
    }
  }, [])

  /** one step at a time: a second click mid-switch used to run two cycles over each other */
  const [switching, setSwitching] = React.useState(false)

  const toggleTheme = async () => {
    if (switching) return
    const isCustom = document.documentElement.getAttribute('data-theme-custom') === 'true'
    const currentAttr = (document.documentElement.getAttribute('data-theme') as 'dark' | 'light') || 'dark'
    const currentMode: ThemeMode = isCustom ? 'custom' : currentAttr
    setSwitching(true)

    try {
      if (currentMode === 'light') {
        // the engine's own theme, made from the defaults the first time round
        const stored = await customizerApi.getTheme().catch(() => ({}))
        const hasStoredVars = stored && Object.keys(stored).length > 0
        if (!hasStoredVars) await customizerApi.updateTheme(deriveThemeVars(DEFAULT_THEME))
        await customizerApi.toggleEngine(true)

        const saved = await customizerApi.getCss().catch(() => '')
        const css = saved || buildCssVariablesString(hasStoredVars ? stored : deriveThemeVars(DEFAULT_THEME))
        // a custom palette replaces the tokens, so it sits on the dark base; stored too, or a restart disagrees
        document.documentElement.setAttribute('data-theme', 'dark')
        await setStringSetting('app_theme', 'dark')
        // sets data-theme-custom and announces the change itself
        injectCustomCss(css)
        setMode('custom')
        window.dispatchEvent(new CustomEvent('customizer-engine-changed', { detail: { enabled: true } }))
        return
      }

      const next: ThemeMode = currentMode === 'dark' ? 'light' : 'dark'
      await customizerApi.toggleEngine(false)
      injectCustomCss('')
      document.documentElement.setAttribute('data-theme', next)
      await setStringSetting('app_theme', next)
      setMode(next)
      window.dispatchEvent(new CustomEvent('customizer-engine-changed', { detail: { enabled: false } }))
    } catch (err) {
      // the engine state and the stored mode go together, so a failure leaves the theme as it was
      console.error('[theme] Could not switch the theme:', err)
    } finally {
      setSwitching(false)
    }
  }

  const label =
    mode === 'dark'
      ? 'Night mode (click for Day mode)'
      : mode === 'light'
        ? 'Day mode (click for Custom theme)'
        : 'Custom theme (click for Night mode)'

  return (
    <button
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      disabled={switching}
      aria-busy={switching}
      className="bg-clear hover-bg-offset"
      style={{
        width: '28px',
        height: '22px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        border: 'none',
        cursor: switching ? 'default' : 'pointer',
        color: mode === 'custom' ? 'var(--color-secondary)' : 'var(--color-text-muted)',
        borderRadius: 'var(--radius-sm)',
        transition: 'background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default)',
        WebkitAppRegion: 'no-drag' as React.CSSProperties['WebkitAppRegion']
      }}
    >
      {mode === 'dark' ? (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        </svg>
      ) : mode === 'light' ? (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      ) : (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
          <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
          <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
          <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
          <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
        </svg>
      )}
    </button>
  )
}

function Titlebar() {
  const setView = useAppStore(s => s.setView)
  const setSettingsTab = useAppStore(s => s.setSettingsTab)
  const canNavigateBack = useAppStore(s => s.canNavigateBack)
  const canNavigateForward = useAppStore(s => s.canNavigateForward)
  const navigateBack = useAppStore(s => s.navigateBack)
  const navigateForward = useAppStore(s => s.navigateForward)
  const platform = appApi.platform()
  const isWindows = platform === 'win32'
  const isMac = platform === 'darwin'
  const barRef = React.useRef<HTMLDivElement>(null)
  // a mac draws its own traffic lights, and they follow the system
  useTitleBarColors(barRef, !isMac)

  return (
    <div
      ref={barRef}
      className="titlebar"
      style={{
        paddingLeft: isMac ? '76px' : undefined,
        paddingRight: isWindows ? '144px' : undefined
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', userSelect: 'none' }}>
        <Wordmark height={15} />
        <div style={{ display: 'flex', alignItems: 'center', gap: '2px', WebkitAppRegion: 'no-drag' as React.CSSProperties['WebkitAppRegion'] }}>
          <button
            type="button"
            onClick={() => {
              if (!canNavigateBack) return
              const store = useAppStore.getState()
              const nextTarget = store.historyBack[store.historyBack.length - 1] ?? store.backTrail[store.backTrail.length - 1]
              if (!nextTarget || nextTarget === store.activeView) return
              withViewTransition(navigateBack)
            }}
            disabled={!canNavigateBack}
            aria-label="Back (Alt+Left)"
            title="Back (Alt+Left)"
            style={{
              width: '22px',
              height: '20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              border: 'none',
              borderRadius: 'var(--radius-sm)',
              cursor: canNavigateBack ? 'pointer' : 'default',
              opacity: canNavigateBack ? 0.8 : 0.25,
              color: 'var(--color-text-muted)',
              transition: 'opacity var(--duration-fast), background var(--duration-fast), color var(--duration-fast)'
            }}
          >
            <ChevronLeft size={13} />
          </button>
          <button
            type="button"
            onClick={() => {
              if (!canNavigateForward) return
              const store = useAppStore.getState()
              const nextTarget = store.historyForward[store.historyForward.length - 1]
              if (!nextTarget || nextTarget === store.activeView) return
              withViewTransition(navigateForward)
            }}
            disabled={!canNavigateForward}
            aria-label="Forward (Alt+Right)"
            title="Forward (Alt+Right)"
            style={{
              width: '22px',
              height: '20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'transparent',
              border: 'none',
              borderRadius: 'var(--radius-sm)',
              cursor: canNavigateForward ? 'pointer' : 'default',
              opacity: canNavigateForward ? 0.8 : 0.25,
              color: 'var(--color-text-muted)',
              transition: 'opacity var(--duration-fast), background var(--duration-fast), color var(--duration-fast)'
            }}
          >
            <ChevronRight size={13} />
          </button>
        </div>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', WebkitAppRegion: 'no-drag' as React.CSSProperties['WebkitAppRegion'] }}>
        <UpdateIndicator
          onOpen={() => {
            setView('settings')
            setSettingsTab('about')
          }}
        />
        <ThemeToggle />
        {platform === 'linux' && (
          <div className="titlebar-controls" style={{ display: 'flex', gap: 'var(--space-0-5)' }}>
            <TitlebarButton onClick={() => appApi.minimize()} label="Minimize">
              <svg width="10" height="1" viewBox="0 0 10 1"><line x1="0" y1="0.5" x2="10" y2="0.5" stroke="currentColor" strokeWidth="1.5"/></svg>
            </TitlebarButton>
            <TitlebarButton onClick={() => appApi.maximize()} label="Maximize">
              <svg width="10" height="10" viewBox="0 0 10 10"><rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" strokeWidth="1.2"/></svg>
            </TitlebarButton>
            <TitlebarButton onClick={() => appApi.close()} label="Close" isClose>
              <svg width="10" height="10" viewBox="0 0 10 10"><line x1="0" y1="0" x2="10" y2="10" stroke="currentColor" strokeWidth="1.5"/><line x1="10" y1="0" x2="0" y2="10" stroke="currentColor" strokeWidth="1.5"/></svg>
            </TitlebarButton>
          </div>
        )}
      </div>
    </div>
  )
}

function TitlebarButton({
  onClick,
  label,
  children,
  isClose = false
}: {
  onClick: () => void
  label: string
  children: React.ReactNode
  isClose?: boolean
}) {
  const [hover, setHover] = React.useState(false)
  return (
    <button
      aria-label={label}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        width: '28px',
        height: '22px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: hover ? (isClose ? 'var(--color-error)' : 'var(--color-surface-offset)') : 'transparent',
        border: 'none',
        cursor: 'pointer',
        color: hover && isClose ? 'white' : 'var(--color-text-faint)',
        borderRadius: 'var(--radius-sm)',
        transition: 'background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default)',
        WebkitAppRegion: 'no-drag' as React.CSSProperties['WebkitAppRegion']
      }}
    >
      {children}
    </button>
  )
}

const MIN_PANEL_WIDTH = 280
const MAX_PANEL_WIDTH = 800
const DEFAULT_PANEL_WIDTH = 380
// sidebar rail plus a usable strip of content; narrower and the panel covers the view
const MIN_CONTENT_WIDTH = 360

function clampPanelWidth(width: number): number {
  const ceiling = Math.max(MIN_PANEL_WIDTH, Math.min(MAX_PANEL_WIDTH, window.innerWidth - MIN_CONTENT_WIDTH))
  return Math.max(MIN_PANEL_WIDTH, Math.min(ceiling, width))
}

type PanelTabId = 'ai-chat' | 'git' | 'item-detail'

function PanelTab({
  id,
  label,
  isSelected,
  onSelect
}: {
  id: PanelTabId
  label: string
  isSelected: boolean
  onSelect: () => void
}) {
  return (
    <button
      role="tab"
      id={`panel-tab-${id}`}
      aria-selected={isSelected}
      aria-controls="right-panel-body"
      // roving tabindex: one tab stop, arrows move within
      tabIndex={isSelected ? 0 : -1}
      onClick={onSelect}
      style={{
        background: 'transparent',
        border: 'none',
        color: isSelected ? 'var(--color-secondary)' : 'var(--color-text-faint)',
        fontSize: 'var(--text-xs)',
        fontWeight: isSelected ? 'var(--weight-semibold)' : 'var(--weight-normal)',
        padding: 'var(--space-1) var(--space-2)',
        borderRadius: 'var(--radius-sm)',
        cursor: 'pointer',
        transition: 'color var(--duration-fast) var(--ease-default)'
      }}
    >
      {label}
    </button>
  )
}

function RightPanel() {
  const aiEnabled = useAiEnabled()
  const rightPanelOpen = useAppStore(s => s.rightPanelOpen)
  const rightPanelContent = useAppStore(s => s.rightPanelContent)
  const setRightPanelContent = useAppStore(s => s.setRightPanelContent)
  const selectedItemId = useAppStore(s => s.selectedItemId)

  const [panelWidth, setPanelWidth] = useState(DEFAULT_PANEL_WIDTH)

  // peer connections are built synchronously and can't await a setting, so the transport caches it
  useEffect(() => {
    void import('./lib/webrtcTransport').then(({ refreshTurnServer }) => refreshTurnServer())
  }, [])

  /** stray drops would navigate the window away; real drop zones handle theirs first */
  useEffect(() => {
    const swallow = (e: DragEvent): void => e.preventDefault()
    window.addEventListener('dragover', swallow)
    window.addEventListener('drop', swallow)
    return () => {
      window.removeEventListener('dragover', swallow)
      window.removeEventListener('drop', swallow)
    }
  }, [])

  useEffect(() => {
    getNumberSetting('right_panel_width', DEFAULT_PANEL_WIDTH)
      .then(w => setPanelWidth(clampPanelWidth(w)))
      .catch(err => console.error('Failed to read right panel width:', err))
  }, [])
  // state not a ref: the width transition must switch off mid-drag or the panel lags a frame
  const [isResizing, setIsResizing] = useState(false)

  // what it showed stays while it closes, so the panel narrows with its content rather than emptying first
  const panel = usePresence(rightPanelOpen)
  const shownContent = useRef(rightPanelContent)
  if (rightPanelOpen) shownContent.current = rightPanelContent
  const content = rightPanelOpen ? rightPanelContent : shownContent.current

  const panelTabs: { id: PanelTabId; label: string }[] = [
    ...(aiEnabled ? [{ id: 'ai-chat' as PanelTabId, label: 'AI Assistant' }] : []),
    { id: 'git', label: 'Git' },
    ...(selectedItemId ? [{ id: 'item-detail' as PanelTabId, label: 'Detail' }] : [])
  ]

  const handleTabKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const current = panelTabs.findIndex(t => t.id === rightPanelContent)
    const delta = e.key === 'ArrowRight' ? 1 : -1
    const next = panelTabs[(current + delta + panelTabs.length) % panelTabs.length]
    setRightPanelContent(next.id)
    document.getElementById(`panel-tab-${next.id}`)?.focus()
  }

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault()
    setIsResizing(true)
    document.body.style.userSelect = 'none'
    document.body.style.cursor = 'col-resize'

    const handleMouseMove = (moveEvent: MouseEvent) => {
      setPanelWidth(clampPanelWidth(window.innerWidth - moveEvent.clientX))
    }

    const handleMouseUp = () => {
      setIsResizing(false)
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
      window.removeEventListener('mousemove', handleMouseMove)
      window.removeEventListener('mouseup', handleMouseUp)
      // persisted on release, keeps the drag off IPC
      setPanelWidth(w => {
        setNumberSetting('right_panel_width', w).catch(err => {
          console.error('Failed to save right panel width:', err)
        })
        return w
      })
    }

    window.addEventListener('mousemove', handleMouseMove)
    window.addEventListener('mouseup', handleMouseUp)
  }

  // shrinking the window mustn't leave the panel wider than the viewport
  useEffect(() => {
    const onResize = () => setPanelWidth(w => clampPanelWidth(w))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  return (
    <div
      style={{
        width: rightPanelOpen ? `${panelWidth}px` : '0',
        overflow: 'hidden',
        transition: isResizing
          ? 'none'
          : rightPanelOpen
            ? 'width var(--duration-normal) var(--ease-enter)'
            : 'width var(--duration-exit) var(--ease-exit)',
        borderLeft: rightPanelOpen ? '1px solid var(--color-surface-offset)' : 'none',
        background: 'var(--color-surface-1)',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        position: 'relative'
      }}
      aria-hidden={!rightPanelOpen}
    >
      {/* resizer handle */}
      {rightPanelOpen && (
        <div
          onMouseDown={handleMouseDown}
          className="right-panel-resizer"
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: '6px',
            cursor: 'col-resize',
            zIndex: 10,
            transition: 'background 150ms ease'
          }}
          title="Drag to resize panel"
        />
      )}
      {panel.mounted && (
        <div style={{ width: `${panelWidth}px`, height: '100%', display: 'flex', flexDirection: 'column' }}>
          <div style={{
            height: '44px',
            borderBottom: '1px solid var(--color-surface-offset)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 var(--space-2) 0 var(--space-4)',
            flexShrink: 0
          }}>
            <div
              role="tablist"
              aria-label="Right panel"
              onKeyDown={handleTabKeyDown}
              style={{ display: 'flex', gap: 'var(--space-1)' }}
            >
              {panelTabs.map(tab => (
                <PanelTab
                  key={tab.id}
                  id={tab.id}
                  label={tab.label}
                  isSelected={content === tab.id}
                  onSelect={() => setRightPanelContent(tab.id)}
                />
              ))}
            </div>
            <button
              className="btn-icon"
              onClick={() => setRightPanelContent(null)}
              aria-label="Close panel"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <div
            id="right-panel-body"
            role="tabpanel"
            aria-labelledby={content ? `panel-tab-${content}` : undefined}
            style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}
          >
            <ErrorBoundary label="This panel" resetKey={content ?? ''}>
              <Suspense fallback={<div className="skeleton" style={{ margin: 'var(--space-4)', height: '64px', borderRadius: 'var(--radius-md)' }} />}>
                {content === 'ai-chat' && aiEnabled && <AiStreamPanel />}
                {content === 'ai-chat' && !aiEnabled && (
                  <p style={{ padding: 'var(--space-4)', fontSize: 'var(--text-xs)', color: 'var(--color-text-faint)' }}>
                    The assistant is switched off in Settings, Features.
                  </p>
                )}
                {content === 'git' && <GitPanel />}
                {content === 'item-detail' && <ItemDetailPanel />}
              </Suspense>
            </ErrorBoundary>
          </div>
        </div>
      )}
    </div>
  )
}


const GOOGLE_FONTS_URLS: Record<string, string> = {
  "'Outfit', sans-serif": 'https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700&display=swap',
  "'Roboto', sans-serif": 'https://fonts.googleapis.com/css2?family=Roboto:wght@400;500;700&display=swap',
  "'Playfair Display', serif": 'https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,600;1,400&display=swap'
}

function applyGoogleFont(fontValue: string) {
  const url = GOOGLE_FONTS_URLS[fontValue]
  let el = document.getElementById('custom-google-font') as HTMLLinkElement | null
  if (url) {
    if (!el) {
      el = document.createElement('link')
      el.id = 'custom-google-font'
      el.rel = 'stylesheet'
      document.head.appendChild(el)
    }
    el.href = url
  } else {
    if (el) el.remove()
  }
}

// top-level shells so App()'s hooks are never conditional
function WidgetShell() {
  useSatelliteTheme()
  return (
    <div style={{ background: 'transparent', width: '100vw', height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <ErrorBoundary label="The widget">
        <Suspense fallback={null}><WidgetView /></Suspense>
      </ErrorBoundary>
    </div>
  )
}
/** satellite windows never run App's startup effect, so they'd ignore the user's theme */
function useSatelliteTheme(): void {
  useEffect(() => {
    applyStoredTheme()
    return watchTheme()
  }, [])
}

// no transparent wrapper: the panel draws its own surface, a flex parent would letterbox it
function TrayShell() {
  return (
    <ErrorBoundary label="The tray panel">
      <Suspense fallback={null}><TrayPanel /></Suspense>
    </ErrorBoundary>
  )
}
function HudShell() {
  useSatelliteTheme()
  return (
    // pinned to the top: the window follows the bar's height a moment later, and a centred bar would bob
    <div style={{ background: 'transparent', width: '100vw', height: '100vh', display: 'flex', alignItems: 'flex-start', justifyContent: 'center' }}>
      <ErrorBoundary label="Quick capture">
        <Suspense fallback={null}><HudView /></Suspense>
      </ErrorBoundary>
    </div>
  )
}

function CollabFollowController() {
  const { followingPeer, stopFollowing } = useCollabFollow()
  const collab = useCollab()
  const activeView = useAppStore(s => s.activeView)
  const setView = useAppStore(s => s.setView)
  const setWorkspace = useAppStore(s => s.setWorkspace)
  const showFloatingRoster =
    collab.active &&
    collab.roster.length > 0 &&
    isSharedCollabView(activeView) &&
    activeView !== 'kanban' &&
    activeView !== 'wall'

  return (
    <>
      <CollabFollowBanner followingPeer={followingPeer} onStop={stopFollowing} />
      <CollabPrivateNotice
        active={collab.active}
        activeView={activeView}
        sharedWorkspace={collab.workspace}
        roster={collab.roster}
        onReturnToShared={() => {
          if (collab.workspace) setWorkspace(collab.workspace)
          setView('kanban')
        }}
      />
      {showFloatingRoster && (
        <div
          data-testid="collab-floating-presence"
          style={{
            position: 'fixed',
            top: '10px',
            right: '16px',
            zIndex: 'var(--z-float)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '4px 10px',
            background: 'var(--color-surface-elevated, var(--color-surface-2))',
            border: '1px solid var(--color-surface-offset)',
            borderRadius: 'var(--radius-full)',
            boxShadow: 'var(--shadow-md)',
            fontSize: 'var(--text-2xs)',
            color: 'var(--color-text-muted)'
          }}
        >
          <span
            style={{
              width: '6px',
              height: '6px',
              borderRadius: '50%',
              background: collab.isReadOnly ? 'var(--color-warning)' : 'var(--color-success, #3fb950)'
            }}
          />
          <span style={{ fontWeight: 'var(--weight-semibold)', color: 'var(--color-text-base)' }}>
            {collab.isHost ? 'Hosting' : collab.isReadOnly ? 'Read-only' : 'Shared'}
          </span>
          <CollabPresenceRoster members={collab.roster} />
        </div>
      )}
    </>
  )
}

export default function App() {
  const activeView = useAppStore(s => s.activeView)
  const setView = useAppStore(s => s.setView)
  const setAvailableWorkspaces = useAppStore(s => s.setAvailableWorkspaces)
  const setWorkspaceList = useAppStore(s => s.setWorkspaceList)
  const setWorkspace = useAppStore(s => s.setWorkspace)
  const toggleRightPanel = useAppStore(s => s.toggleRightPanel)
  // the shortcut handler binds once, so it reads the flag through a ref
  const appAiEnabled = useAiEnabled()
  const aiEnabledRef = useRef(appAiEnabled)
  aiEnabledRef.current = appAiEnabled
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [showOnboarding, setShowOnboarding] = useState(false)
  // once after an update; a first install gets the tour instead
  const whatsNew = useWhatsNew()

  // shown once; read, not pushed, so a slow first paint can't race it
  useEffect(() => {
    let cancelled = false
    getBoolSetting(ONBOARDING_SEEN_KEY, false)
      .then(seen => { if (!cancelled && !seen) setShowOnboarding(true) })
      .catch(() => {})

    // replays come through the shared cross-view event
    const replay = (): void => setShowOnboarding(true)
    window.addEventListener('replay-onboarding', replay)
    return () => { cancelled = true; window.removeEventListener('replay-onboarding', replay) }
  }, [])

  /** Done/Skip are remembered, Escape isn't: one stray press used to retire the tour for good */
  const closeOnboarding = useCallback((remember: boolean) => {
    setShowOnboarding(false)
    if (remember) setBoolSetting(ONBOARDING_SEEN_KEY, true).catch(() => {})
  }, [])

  /** shares createWorkspace with Settings, so both make identical workspaces */
  const createOnboardingWorkspace = useCallback(async (name: string, templateId: string) => {
    const slug = slugifyWorkspace(name)
    if (!slug) throw new Error('That name has no letters or numbers in it.')

    const existing = await readWorkspaceList()
    if (existing.some(c => c.slug === slug)) {
      throw new Error(`A workspace called "${slug}" already exists.`)
    }

    const entry: WorkspaceEntry = {
      slug,
      name: name.trim(),
      color: ONBOARDING_COLORS[existing.length % ONBOARDING_COLORS.length]
    }
    const { list } = await createWorkspace(existing, entry, templateId)

    setWorkspaceList(list)
    setAvailableWorkspaces(list.map(c => c.slug))
    setWorkspace(slug)
  }, [setWorkspaceList, setAvailableWorkspaces, setWorkspace])

  // read by the shortcut handler, which registers once
  const showOnboardingRef = useRef(showOnboarding)
  showOnboardingRef.current = showOnboarding

  // capture phase and swallows the click, so skip images standing in for a card, button or link
  useEffect(() => {
    const handleImageClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.tagName !== 'IMG') return

      const img = target as HTMLImageElement
      // chrome and logos are decoration
      if (img.alt === 'Checkpoint Logo' || img.closest('#context-switcher')) return
      if (img.closest('button, a, [role="button"], [data-no-lightbox]')) return

      const src = img.src || img.getAttribute('src')
      if (!src) return

      const isAttachedMedia = src.startsWith('checkpoint-media://') || src.startsWith('blob:')
      const isMarkdownImg = img.closest('.markdown-body') !== null
      if (isAttachedMedia || isMarkdownImg) {
        e.preventDefault()
        e.stopPropagation()
        setLightboxSrc(src)
      }
    }
    document.addEventListener('click', handleImageClick, true)
    return () => document.removeEventListener('click', handleImageClick, true)
  }, [])

  // an explicit default context wins over the last active one; it used to be saved but never read
  const loadContexts = useCallback(async () => {
    try {
      const contexts = await getContexts()
      if (contexts.length > 0) {
        setAvailableWorkspaces(contexts)

        let list: WorkspaceEntry[] = await readWorkspaceList()
        if (list.length === 0) {
          list = contexts.map((slug, i) => ({
            slug,
            name: slug.charAt(0).toUpperCase() + slug.slice(1),
            color: ['#1e45fc', '#cdf12b', '#10b981', '#f97316', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899'][i % 8]
          }))
          writeWorkspaceList(list).catch(() => {})
        }
        setWorkspaceList(list)

        const defaultContext = await getStringSetting('default_context', '')
        const savedContext = await getStringSetting('active_context', '')
        const startContext =
          defaultContext && contexts.includes(defaultContext) ? defaultContext
          : savedContext && contexts.includes(savedContext) ? savedContext
          : contexts[0] // fall back to the first context
        if (startContext) {
          setWorkspace(startContext)
        }
      }
    } catch {
      // db not ready yet, keep defaults
    }
  }, [setAvailableWorkspaces, setWorkspaceList, setWorkspace])

  // apply the start view before the redirect guard, or checkEnabledViews bounces it
  const startViewAppliedRef = useRef(false)
  const shortcutBindingsRef = useRef<ShortcutBindings>(defaultBindings())

  useEffect(() => {
    const load = () => {
      loadBindings()
        .then(b => { shortcutBindingsRef.current = b })
        .catch(err => console.error('Failed to load shortcuts:', err))
    }
    load()
    window.addEventListener('settings-update-shortcuts', load)
    return () => window.removeEventListener('settings-update-shortcuts', load)
  }, [])

  useEffect(() => {
    resolveStartView()
      .then(view => {
        if (view) setView(view)
      })
      .catch(err => console.error('Failed to resolve start view:', err))
      .finally(() => {
        startViewAppliedRef.current = true
      })
  }, [setView])

  useEffect(() => {
    loadContexts()

    getBoolSetting('appearance_compact', false).then((compact) => {
      if (compact) document.documentElement.setAttribute('data-compact', 'true')
    }).catch(console.error)

    // saved by Settings but never read on boot, so every launch reset to dark
    getStringSetting('app_theme', '').then((t) => {
      if (!t) return
      if (t === 'system') {
        const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
        document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light')
      } else if (t === 'dark' || t === 'light') {
        document.documentElement.setAttribute('data-theme', t)
      }
    }).catch(console.error)

    // used to apply only once the Appearance tab opened
    getEnumSetting('appearance_font_size', ['small', 'medium', 'large'] as const, 'medium')
      .then(applyFontSize)
      .catch(console.error)

    // the engine's startup broadcast lands before mount; subscribe for edits, fetch below for this launch
    const applyThemeCss = (css: string): void => {
      let el = document.getElementById('user-theme') as HTMLStyleElement | null
      if (!el) {
        el = document.createElement('style')
        el.id = 'user-theme'
        document.head.appendChild(el)
      }
      el.textContent = css

      const fontMatch = css.match(/--font-sans\s*:\s*([^;}\n]+)/)
      if (fontMatch) {
        const fontValue = fontMatch[1].trim()
        applyGoogleFont(fontValue)
      } else {
        const elFont = document.getElementById('custom-google-font')
        if (elFont) elFont.remove()
      }
    }

    const unsubTheme = onThemeUpdate(applyThemeCss)
    // fetch what applies now, independent of any broadcast
    customizerApi.getCss()
      .then(css => { if (css) applyThemeCss(css) })
      .catch(console.error)

    const unsubNavigate = appApi.onNavigateToView((view: string) => {
      // settings:<tab> opens one tab, so a notice can point at the screen that answers it
      const [base, tab] = view.split(':')
      if (base === 'settings' && tab) useAppStore.getState().setSettingsTab(tab as SettingsTab)
      setView(base as ActiveView)
    })

    // MCP writes skip the IPC views refresh on; re-dispatch the DOM events they already listen for
    const unsubMcp = mcpApi.onDataChanged(() => {
      window.dispatchEvent(new CustomEvent('kanban-refresh'))
      window.dispatchEvent(new CustomEvent('item-updated'))
      window.dispatchEvent(new CustomEvent('wall-refresh'))
    })

    // matched against the user's bindings
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.altKey && e.key === 'ArrowLeft') || e.key === 'BrowserBack') {
        if (!isTypingTarget(e.target)) {
          e.preventDefault()
          const store = useAppStore.getState()
          if (!store.canNavigateBack && store.backTrail.length === 0) return
          const nextTarget = store.historyBack[store.historyBack.length - 1] ?? store.backTrail[store.backTrail.length - 1]
          if (!nextTarget || nextTarget === store.activeView) return
          withViewTransition(() => store.navigateBack())
          return
        }
      }
      if ((e.altKey && e.key === 'ArrowRight') || e.key === 'BrowserForward') {
        if (!isTypingTarget(e.target)) {
          e.preventDefault()
          const store = useAppStore.getState()
          if (!store.canNavigateForward) return
          const nextTarget = store.historyForward[store.historyForward.length - 1]
          if (!nextTarget || nextTarget === store.activeView) return
          withViewTransition(() => store.navigateForward())
          return
        }
      }

      const shortcut = globalShortcutFor(e, shortcutBindingsRef.current)
      if (!shortcut) return

      e.preventDefault()
      switch (shortcut.action.kind) {
        case 'view': {
          const view = shortcut.action.view
          if (view === useAppStore.getState().activeView) return
          withViewTransition(() => setView(view))
          break
        }
        case 'toggleAiPanel':
          if (aiEnabledRef.current) toggleRightPanel('ai-chat')
          break
        case 'openSettings':
          if (useAppStore.getState().activeView === 'settings') return
          withViewTransition(() => setView('settings'))
          break
        case 'openPalette':
          // not during the tour: it opened over the tour and one Escape closed both for good
          if (!showOnboardingRef.current) setPaletteOpen(open => !open)
          break
      }
    }

    const handleMouseNav = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault()
        const store = useAppStore.getState()
        if (!store.canNavigateBack && store.backTrail.length === 0) return
        const nextTarget = store.historyBack[store.historyBack.length - 1] ?? store.backTrail[store.backTrail.length - 1]
        if (!nextTarget || nextTarget === store.activeView) return
        withViewTransition(() => store.navigateBack())
      } else if (e.button === 4) {
        e.preventDefault()
        const store = useAppStore.getState()
        if (!store.canNavigateForward) return
        const nextTarget = store.historyForward[store.historyForward.length - 1]
        if (!nextTarget || nextTarget === store.activeView) return
        withViewTransition(() => store.navigateForward())
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown)
    window.addEventListener('mouseup', handleMouseNav)

    return () => {
      unsubTheme()
      unsubNavigate()
      unsubMcp()
      window.removeEventListener('keydown', handleGlobalKeyDown)
      window.removeEventListener('mouseup', handleMouseNav)
    }
  }, [loadContexts, setView, toggleRightPanel])

  // leave a view that just got disabled in settings
  const checkEnabledViews = useCallback(async () => {
    if (!startViewAppliedRef.current) return
    try {
      const enabled = await readViewFeatures()
      if (!enabled[activeView]) {
        setView(firstEnabledView(enabled))
      }
    } catch (err) {
      console.error('Failed checking enabled views in App:', err)
    }
  }, [activeView, setView])

  useEffect(() => {
    checkEnabledViews()
    window.addEventListener('settings-update-features', checkEnabledViews)
    return () => window.removeEventListener('settings-update-features', checkEnabledViews)
  }, [checkEnabledViews])

  // a first visit to a screen used to show its loading screen, which React then holds for 300 ms
  useEffect(preloadScreensWhenIdle, [])

  function renderView() {
    switch (activeView) {
      case 'log':       return <LogView />
      case 'kanban':    return <KanbanView />
      case 'backlog':   return <BacklogView />
      case 'calendar':  return <CalendarView />
      case 'renewals':  return <RenewalsView />
      case 'focus':     return <FocusView />
      case 'notes':     return <NotesView />
      case 'wall':      return <WallView />
      case 'clipboard': return <ClipboardView />
      case 'analytics': return <AnalyticsView />
      case 'settings':  return <SettingsView />
      case 'workspaces': return <WorkspacesView />
      case 'cheatsheets': return <CheatsheetsView />
      case 'gamedev':   return <GameDevView />
      default:          return null
    }
  }

  return (
    <ToastProvider>
      <ConfirmProvider>
        <CollabProvider>
          <CollabFollowController />
          <FocusTimerEngine />
          {/* outside the net below, so a broken window can still be reported */}
          <ProblemReporter />
          {/* outermost net: a throw in the titlebar or sidebar would otherwise white out the window */}
          <ErrorBoundary label="Checkpoint">
          <Suspense fallback={null}>
            <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
            {showOnboarding && (
              <OnboardingTour
                onCreateWorkspace={createOnboardingWorkspace}
                onClose={closeOnboarding}
              />
            )}
            <Presence show={!!whatsNew && !showOnboarding}>
              {whatsNew && !showOnboarding && (
                <WhatsNewDialog version={whatsNew.version} releases={whatsNew.releases} onClose={whatsNew.dismiss} />
              )}
            </Presence>
          </Suspense>
          <div className="app-shell">
            <Titlebar />
            <div className="app-body">
              <Sidebar />
              <main
                id="main-content"
                className="app-content"
                role="main"
                aria-label={`${activeView} view`}
              >
                <ErrorBoundary label="This view" resetKey={activeView}>
                  <Suspense fallback={<ViewSkeleton />}>
                    {renderView()}
                  </Suspense>
                </ErrorBoundary>
              </main>
              <RightPanel />
            </div>
          </div>
          </ErrorBoundary>
          <Lightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
        </CollabProvider>
      </ConfirmProvider>
    </ToastProvider>
  )
}

// picks a standalone shell or the full app
export function AppRouter() {
  const hash = window.location.hash
  if (hash === '#widget') return <WidgetShell />
  if (hash === '#hud')    return <HudShell />
  if (hash === '#tray')   return <TrayShell />
  return <App />
}