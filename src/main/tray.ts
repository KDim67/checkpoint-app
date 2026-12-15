/** frameless window, not a native Menu: windows menus can't be styled, show counts or hold toggles */

import { app, BrowserWindow, Tray, nativeImage, screen } from 'electron'
import { join } from 'path'
import { IpcChannels } from '../shared/ipcChannels'
import { getSetting, setSetting } from './db'
import { revealMainWindow } from './windows'
import {
  normalizeStartupSettings,
  reconcile,
  shouldStartHidden,
  MINIMISED_FLAG,
  type StartupSettings
} from '../shared/startupSettings'

const STARTUP_SETTING_KEY = 'startup_settings'

const PANEL_WIDTH = 304
/** starting height only; the panel measures itself since font size grows it and a fixed height clipped Quit */
const PANEL_HEIGHT = 380
/** so a bad measurement can't fill the screen */
const PANEL_MIN_HEIGHT = 200
const PANEL_MAX_HEIGHT = 720

let panelHeight = PANEL_HEIGHT
/** keeps the panel off the taskbar */
const PANEL_MARGIN = 8
/** suppresses blur->right-click reopen flicker when right-clicking the tray icon to dismiss */
const TOGGLE_DEBOUNCE_MS = 180

let tray: Tray | null = null
let panel: BrowserWindow | null = null
let panelReady = false
let lastHiddenAt = 0

export function getStartupSettings(): StartupSettings {
  return normalizeStartupSettings(getSetting<unknown>(STARTUP_SETTING_KEY, null))
}

/** openAtLogin lives in the registry, so write it through or the checkbox drifts */
export function setStartupSettings(next: unknown): StartupSettings {
  const settings = reconcile(normalizeStartupSettings(next))
  setSetting(STARTUP_SETTING_KEY, settings)

  // Unpackaged runs point process.execPath at bare electron.exe — never register that for Windows startup.
  if (app.isPackaged) {
    try {
      app.setLoginItemSettings({
        openAtLogin: settings.openAtLogin,
        // lets a login launch start hidden, read back at startup
        args: settings.startMinimised ? [MINIMISED_FLAG] : []
      })
    } catch (err) {
      console.error('[tray] Could not update the login item:', err)
    }
  }

  if (settings.showTrayIcon) createTray()
  else destroyTray()

  // same switches in the tray and Settings, keep them in step
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(IpcChannels.STARTUP_CHANGED, settings)
  }

  return settings
}

/** started at login, stay in the tray */
export function launchedMinimised(): boolean {
  // a failed settings read mustn't cost the window
  try {
    return shouldStartHidden(process.argv, getStartupSettings())
  } catch (err) {
    console.error('[tray] Could not read the startup settings:', err)
    return false
  }
}

function panelPosition(): { x: number; y: number } {
  const bounds = tray?.getBounds()
  const cursor = screen.getCursorScreenPoint()
  // getBounds is empty on some windows setups, fall back to the cursor that clicked
  const anchor = bounds && bounds.width > 0 ? bounds : { x: cursor.x, y: cursor.y, width: 0, height: 0 }
  const display = screen.getDisplayNearestPoint({ x: anchor.x, y: anchor.y })
  const area = display.workArea

  // taskbar can be on any edge, so go above or below by which half the icon's in
  const x = Math.round(
    Math.min(Math.max(anchor.x + anchor.width / 2 - PANEL_WIDTH / 2, area.x + PANEL_MARGIN),
      area.x + area.width - PANEL_WIDTH - PANEL_MARGIN)
  )
  const below = anchor.y < area.y + area.height / 2
  const y = below
    ? Math.round(anchor.y + anchor.height + PANEL_MARGIN)
    : Math.round(anchor.y - panelHeight - PANEL_MARGIN)

  return { x, y: Math.round(Math.min(Math.max(y, area.y + PANEL_MARGIN), area.y + area.height - panelHeight - PANEL_MARGIN)) }
}

function createPanel(): BrowserWindow {
  if (panel && !panel.isDestroyed()) return panel

  panelReady = false
  panel = new BrowserWindow({
    width: PANEL_WIDTH,
    height: panelHeight,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    // focusable so blur can dismiss it
    focusable: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: true
    }
  })

  const current = panel
  current.once('ready-to-show', () => {
    if (panel === current) panelReady = true
  })
  current.on('blur', () => hidePanel())
  current.on('closed', () => {
    if (panel === current) {
      panel = null
      panelReady = false
    }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    current.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#tray`)
  } else {
    current.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'tray' })
  }
  return current
}

/** reposition too: it sits above the taskbar, growing downward would push it off-screen */
export function setPanelHeight(height: number): void {
  const next = Math.round(Math.min(Math.max(height, PANEL_MIN_HEIGHT), PANEL_MAX_HEIGHT))
  if (next === panelHeight) return
  panelHeight = next
  if (!panel || panel.isDestroyed()) return
  panel.setContentSize(PANEL_WIDTH, panelHeight)
  const { x, y } = panelPosition()
  panel.setPosition(x, y, false)
}

function presentPanel(win: BrowserWindow): void {
  if (win.isDestroyed()) return
  const { x, y } = panelPosition()
  win.setPosition(x, y, false)
  win.show()
  win.focus()
}

function showPanel(): void {
  const win = createPanel()
  if (panelReady) {
    presentPanel(win)
    return
  }
  // Wait for first paint on cold open to avoid a blank transparent flash
  let shown = false
  const reveal = (): void => {
    if (shown || win.isDestroyed() || panel !== win) return
    shown = true
    panelReady = true
    clearTimeout(fallback)
    presentPanel(win)
  }
  const fallback = setTimeout(reveal, 500)
  win.once('ready-to-show', reveal)
}

export function hidePanel(): void {
  if (panel && !panel.isDestroyed() && panel.isVisible()) {
    lastHiddenAt = Date.now()
    panel.hide()
  }
}

function togglePanel(): void {
  if (panel && !panel.isDestroyed() && panel.isVisible()) {
    hidePanel()
    return
  }
  if (Date.now() - lastHiddenAt < TOGGLE_DEBOUNCE_MS) return
  showPanel()
}

export function showMainWindow(): void {
  hidePanel()
  revealMainWindow()
}

function createTray(): void {
  if (tray && !tray.isDestroyed()) return

  const iconFile = process.platform === 'win32' ? '../../resources/icon.ico' : '../../resources/icon.png'
  const icon = nativeImage.createFromPath(join(__dirname, iconFile))
  if (icon.isEmpty()) {
    console.error('[tray] Icon could not be loaded; not creating a tray icon.')
    return
  }

  // Multi-size .ico lets Windows pick the exact DPI frame (16/20/24/32); non-Windows downscales the PNG.
  tray = new Tray(process.platform === 'win32' ? icon : icon.resize({ width: 16, height: 16 }))
  tray.setToolTip('Checkpoint')

  // left-click opens the app, right-click the panel, like the rest of the tray
  tray.on('click', () => showMainWindow())
  tray.on('double-click', () => showMainWindow())
  tray.on('right-click', () => togglePanel())
}

function destroyTray(): void {
  hidePanel()
  if (panel && !panel.isDestroyed()) { panel.destroy(); panel = null }
  if (tray && !tray.isDestroyed()) { tray.destroy(); tray = null }
}

function cleanupDevLoginItem(): void {
  if (app.isPackaged || process.platform !== 'win32') return
  try {
    const current = app.getLoginItemSettings()
    const execLower = process.execPath.toLowerCase()
    const staleItems = (current.launchItems ?? []).filter(
      item => item.scope !== 'machine' && item.path.toLowerCase() === execLower
    )
    for (const item of staleItems) {
      app.setLoginItemSettings({ openAtLogin: false, name: item.name, path: item.path })
    }
    if (staleItems.length === 0 && current.executableWillLaunchAtLogin) {
      app.setLoginItemSettings({ openAtLogin: false })
    }
  } catch (err) {
    console.error('[tray] Could not clean up dev login item:', err)
  }
}

export function initializeTray(): void {
  cleanupDevLoginItem()
  const settings = getStartupSettings()
  if (settings.showTrayIcon) createTray()
}
