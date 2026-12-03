/** tray panel contents, size and actions */

import { app, ipcMain } from 'electron'
import { IpcChannels } from '../../shared/ipcChannels'
import { isDueToday, isOverdue } from '../../shared/dueDate'
import { needsAttention } from '../../shared/renewal'
import { getDb, getSetting } from '../db'
import { readContextList } from '../db/contextTransfer'
import { hudShortcut } from '../appShortcuts'
import { listRenewals } from '../renewals'
import { beginQuit, sendToWindow } from '../windows'

function formatShortcutDisplay(accelerator: string): string {
  if (!accelerator) return ''
  return accelerator
    .replace(/CommandOrControl|CmdOrCtrl/gi, process.platform === 'darwin' ? '⌘' : 'Ctrl')
    .replace(/Control/gi, 'Ctrl')
    .replace(/Command/gi, '⌘')
}

export function registerTrayHandlers(): void {
  ipcMain.handle(IpcChannels.TRAY_SUMMARY, async () => {
    try {
      const db = getDb()
      const now = Date.now()
      const countRow = db
        .prepare(
          `SELECT COUNT(*) AS open FROM items
           WHERE status NOT IN ('done', 'archived') AND type IN ('card', 'task')`
        )
        .get() as { open: number } | undefined
      // Only fetch dated rows for local-timezone overdue/today classification
      const datedRows = db
        .prepare(
          `SELECT due_at FROM items
           WHERE status NOT IN ('done', 'archived') AND type IN ('card', 'task') AND due_at IS NOT NULL`
        )
        .all() as { due_at: number }[]

      let overdue = 0
      let dueToday = 0
      for (const { due_at } of datedRows) {
        if (isOverdue(due_at, now)) overdue++
        else if (isDueToday(due_at, now)) dueToday++
      }

      const activeSlug = getSetting<string>('active_context', 'default')
      const workspaces = readContextList(db) ?? []
      const activeWorkspace = workspaces.find(w => w.slug === activeSlug)
      const context = typeof activeWorkspace?.name === 'string' && activeWorkspace.name.trim()
        ? activeWorkspace.name.trim()
        : activeSlug
      const contextColor = typeof activeWorkspace?.color === 'string' && activeWorkspace.color.trim()
        ? activeWorkspace.color.trim()
        : ''

      const globalEnabled = getSetting<string>('global_shortcuts_enabled', 'true') !== 'false'
      const hudEnabled = getSetting<string>('feature_hud', 'true') !== 'false'
      const captureShortcut = globalEnabled && hudEnabled ? formatShortcutDisplay(hudShortcut()) : ''

      return {
        context,
        contextColor,
        captureShortcut,
        overdue,
        dueToday,
        open: countRow?.open ?? 0,
        renewalsSoon: listRenewals(undefined, now).filter(r => needsAttention(r.status, r.meta, now)).length
      }
    } catch (err) {
      console.error('[tray] Could not build the summary:', err)
      return { context: '', contextColor: '', captureShortcut: '', overdue: 0, dueToday: 0, open: 0, renewalsSoon: 0 }
    }
  })

  ipcMain.handle(IpcChannels.TRAY_RESIZE, async (_event, height: number) => {
    const { setPanelHeight } = await import('../tray')
    if (Number.isFinite(height)) setPanelHeight(height)
    return { ok: true as const }
  })

  ipcMain.handle(IpcChannels.TRAY_ACTION, async (_event, action: string) => {
    const { showMainWindow, hidePanel } = await import('../tray')
    switch (action) {
      case 'open':
        showMainWindow()
        break
      case 'backlog':
        showMainWindow()
        sendToWindow(IpcChannels.APP_NAVIGATE_TO_VIEW, 'backlog')
        break
      case 'renewals':
        showMainWindow()
        sendToWindow(IpcChannels.APP_NAVIGATE_TO_VIEW, 'renewals')
        break
      case 'capture': {
        hidePanel()
        // showHud not enableHud, the latter only registers the hotkey so the button did nothing
        const { showHud } = await import('../hud')
        showHud()
        break
      }
      case 'quit':
        hidePanel()
        beginQuit()
        app.quit()
        break
      case 'close':
        hidePanel()
        break
    }
    return { ok: true as const }
  })
}
