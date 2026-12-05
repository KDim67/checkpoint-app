import { BrowserWindow, globalShortcut } from 'electron'
import { join } from 'path'
import { IpcChannels } from '../shared/ipcChannels'

let hudWindow: BrowserWindow | null = null
let lastHudHeight = 0

const HUD_WIDTH = 600
/** the bar alone, and the bar with its longest list of suggestions */
const HUD_MIN_HEIGHT = 64
const HUD_MAX_HEIGHT = 420

function isHudAlive(): boolean {
  return Boolean(hudWindow && (typeof hudWindow.isDestroyed !== 'function' || !hudWindow.isDestroyed()))
}

function createHudWindow(): BrowserWindow {
  if (isHudAlive() && hudWindow) return hudWindow

  const preloadPath = join(__dirname, '../preload/index.mjs')

  hudWindow = new BrowserWindow({
    width: HUD_WIDTH,
    height: HUD_MIN_HEIGHT,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    center: true,
    show: false,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: true
    }
  })

  lastHudHeight = HUD_MIN_HEIGHT
  hudWindow.on('closed', () => {
    hudWindow = null
    lastHudHeight = 0
  })

  hudWindow.on('blur', () => {
    hideHud()
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    hudWindow.loadURL(`${process.env['ELECTRON_RENDERER_URL']}#hud`)
  } else {
    hudWindow.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'hud' })
  }

  return hudWindow
}

export function showHud(): void {
  if (!isHudAlive()) {
    createHudWindow()
  }
  if (isHudAlive() && hudWindow) {
    hudWindow.show()
    hudWindow.focus()
  }
}

/** also sends a reset signal; the HUD sizes itself to what it shows after that */
export function hideHud(): void {
  if (isHudAlive() && hudWindow && hudWindow.isVisible()) {
    hudWindow.hide()
    hudWindow.webContents.send(IpcChannels.HUD_RESET)
  }
}

export function toggleHud(): void {
  if (isHudAlive() && hudWindow && hudWindow.isVisible()) {
    hideHud()
  } else {
    showHud()
  }
}

let activeHotkey = ''

/** registers the shortcut and pre-creates the window hidden */
export function enableHud(shortcut: string = 'CommandOrControl+Alt+K'): void {
  if (activeHotkey) {
    globalShortcut.unregister(activeHotkey)
    activeHotkey = ''
  }

  if (shortcut) {
    activeHotkey = shortcut
    const registered = globalShortcut.register(activeHotkey, () => {
      toggleHud()
    })

    if (!registered) {
      console.warn(`[shortcuts] Could not register global HUD hotkey "${activeHotkey}" — another application or Windows may already be using it.`)
      activeHotkey = ''
    }
  }

  createHudWindow()
}

export function disableHud(): void {
  if (activeHotkey) {
    globalShortcut.unregister(activeHotkey)
    activeHotkey = ''
  }

  if (hudWindow) {
    hudWindow.destroy()
    hudWindow = null
  }
}

/** the HUD asks for its content's height; a bad or huge ask can't hide it or cover the screen */
export function resizeHud(height: number): void {
  if (!isHudAlive() || !hudWindow || typeof height !== 'number' || !Number.isFinite(height)) return
  const next = Math.round(Math.min(HUD_MAX_HEIGHT, Math.max(HUD_MIN_HEIGHT, height)))
  if (next === lastHudHeight) return
  lastHudHeight = next
  // setSize only ever grows a transparent window that can't be resized by hand; this shrinks it too
  hudWindow.setContentSize(HUD_WIDTH, next)
}
