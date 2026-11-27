/** the calendar screen; every handler answers with a result, a throw would reach the renderer as main's stack */

import { BrowserWindow, dialog, ipcMain } from 'electron'
import { readFileSync, writeFileSync } from 'fs'
import { basename, extname } from 'path'
import { IpcChannels } from '../../shared/ipcChannels'
import type { CalendarResult } from '../../shared/calendarApi'
import { isAllDay } from '../../shared/dueDate'

// often enough that a meeting added an hour ago shows; each calendar still waits its own half hour
const SWEEP_MS = 5 * 60_000

async function guarded<T>(what: string, fn: () => CalendarResult<T> | Promise<CalendarResult<T>>): Promise<CalendarResult<T>> {
  try {
    return await fn()
  } catch (err) {
    console.error(`[calendar] Could not ${what}:`, err)
    return { ok: false, reason: err instanceof Error ? err.message : String(err) }
  }
}

async function announce(): Promise<void> {
  const { sendToWindow } = await import('../windows')
  sendToWindow(IpcChannels.CALENDAR_CHANGED)
}

let sweeping = false
let winSyncTimer: ReturnType<typeof setTimeout> | null = null

async function isWindowsSyncEnabled(): Promise<boolean> {
  if (process.platform !== 'win32') return false
  const { getSetting } = await import('../db')
  const raw = getSetting<unknown>('windows_calendar_sync', 'false')
  return raw === true || raw === 'true'
}

async function runWindowsSyncIfEnabled(): Promise<void> {
  if (!(await isWindowsSyncEnabled())) return
  const { syncWithWindowsCalendar } = await import('../calendar/windowsCalendar')
  const { upsertLocalCalendar } = await import('../calendar/icalStore')
  const res = await syncWithWindowsCalendar(null, (tag, name, ics) =>
    upsertLocalCalendar(`local://${tag}`, name, ics)
  )
  if (res.ok) await announce()
}

function scheduleWindowsSync(): void {
  if (process.platform !== 'win32') return
  if (winSyncTimer) clearTimeout(winSyncTimer)
  winSyncTimer = setTimeout(() => {
    winSyncTimer = null
    void runWindowsSyncIfEnabled().catch(err => console.error('[calendar] Windows auto-sync failed:', err))
  }, 2500)
}

/** subscribed calendars refresh while the app is open, the tab or not */
export function startCalendarRefresh(): void {
  setInterval(() => {
    if (sweeping) return
    sweeping = true
    void (async () => {
      try {
        const { refreshSubscriptions } = await import('../calendar/icalStore')
        if (await refreshSubscriptions()) await announce()
        await runWindowsSyncIfEnabled()
      } catch (err) {
        console.error('[calendar] The refresh sweep failed:', err)
      } finally {
        sweeping = false
      }
    })()
  }, SWEEP_MS)
}

export function registerCalendarHandlers(): void {
  ipcMain.handle(IpcChannels.CALENDAR_ENTRIES, (_event, query) =>
    guarded('read the calendar', async () => {
      const { calendarEntries } = await import('../calendar/service')
      return calendarEntries(query)
    })
  )

  ipcMain.handle(IpcChannels.CALENDAR_MOVE, (_event, itemId: unknown, due: unknown) =>
    guarded('move a due date', async () => {
      const { moveDue } = await import('../calendar/service')
      const res = moveDue(itemId, due)
      if (res.ok) scheduleWindowsSync()
      return res
    })
  )

  ipcMain.handle(IpcChannels.CALENDAR_QUICK_ADD, (_event, input) =>
    guarded('add from the calendar', async () => {
      const { quickAdd } = await import('../calendar/service')
      const res = quickAdd(input)
      if (res.ok) scheduleWindowsSync()
      return res
    })
  )

  ipcMain.handle(IpcChannels.CALENDAR_SUBSCRIPTIONS, () =>
    guarded('list calendars', async () => {
      const { listSubscriptions } = await import('../calendar/icalStore')
      return { ok: true, value: listSubscriptions() }
    })
  )

  ipcMain.handle(IpcChannels.CALENDAR_SUBSCRIBE, (_event, input) =>
    guarded('add a calendar', async () => {
      const { addSubscription } = await import('../calendar/icalStore')
      const added = await addSubscription(input ?? {})
      if (added.ok) await announce()
      return added
    })
  )

  ipcMain.handle(IpcChannels.CALENDAR_UPDATE_SUBSCRIPTION, (_event, id: unknown, patch: unknown) =>
    guarded('change a calendar', async () => {
      const { updateSubscription } = await import('../calendar/icalStore')
      if (typeof id !== 'string' || !patch || typeof patch !== 'object') return { ok: false, reason: 'That change was malformed.' }
      const updated = updateSubscription(id, patch)
      if (!updated.ok) return updated
      await announce()
      return { ok: true, value: true as const }
    })
  )

  ipcMain.handle(IpcChannels.CALENDAR_UNSUBSCRIBE, (_event, id: unknown) =>
    guarded('remove a calendar', async () => {
      const { removeSubscription } = await import('../calendar/icalStore')
      if (typeof id !== 'string') return { ok: false, reason: 'No calendar named.' }
      removeSubscription(id)
      await announce()
      return { ok: true, value: true as const }
    })
  )

  ipcMain.handle(IpcChannels.CALENDAR_REFRESH, (_event, force: unknown, olderThanMs: unknown) =>
    guarded('refresh calendars', async () => {
      const { refreshSubscriptions, REFRESH_EVERY_MS } = await import('../calendar/icalStore')
      const age = typeof olderThanMs === 'number' && olderThanMs >= 0 ? olderThanMs : REFRESH_EVERY_MS
      const changed = await refreshSubscriptions(force === true, age)
      if (changed) await announce()
      return { ok: true, value: changed }
    })
  )

  ipcMain.handle(IpcChannels.CALENDAR_IMPORT_ICS, (_event, input: unknown) =>
    guarded('import an .ics file', async () => {
      const win = BrowserWindow.getFocusedWindow()
      const picked = await dialog.showOpenDialog(win ?? undefined as never, {
        title: 'Import .ics calendar',
        filters: [{ name: 'iCalendar', extensions: ['ics'] }],
        properties: ['openFile']
      })
      if (picked.canceled || picked.filePaths.length === 0) {
        return { ok: false, reason: 'Cancelled.' }
      }
      const filePath = picked.filePaths[0]
      const text = readFileSync(filePath, 'utf8')
      const name = basename(filePath, extname(filePath)) || 'Imported Calendar'
      const opts = (input && typeof input === 'object' ? input : {}) as { color?: string; workspace?: string | null }
      const { addLocalIcs } = await import('../calendar/icalStore')
      const res = addLocalIcs(name, text, opts)
      if (res.ok) await announce()
      return res
    })
  )

  ipcMain.handle(IpcChannels.CALENDAR_EXPORT_ICS, (_event, workspaces: unknown) =>
    guarded('export .ics calendar', async () => {
      const win = BrowserWindow.getFocusedWindow()
      const save = await dialog.showSaveDialog(win ?? undefined as never, {
        title: 'Export Calendar (.ics)',
        defaultPath: 'checkpoint-calendar.ics',
        filters: [{ name: 'iCalendar', extensions: ['ics'] }]
      })
      if (save.canceled || !save.filePath) return { ok: false, reason: 'Cancelled.' }

      const { getDb } = await import('../db')
      const scopeList = Array.isArray(workspaces) ? workspaces.filter((w): w is string => typeof w === 'string') : null
      const scopeSql = scopeList === null ? '' : ` AND context IN (${scopeList.map(() => '?').join(', ') || 'NULL'})`
      const rows = getDb()
        .prepare(
          `SELECT id, title, body, context, due_at
           FROM items
           WHERE due_at IS NOT NULL AND type IN ('card', 'task') AND status != 'archived'${scopeSql}
           ORDER BY due_at LIMIT 2000`
        )
        .all(...(scopeList ?? [])) as { id: string; title: string; body: string; context: string; due_at: number }[]

      const { appointmentsToIcs } = await import('../calendar/windowsCalendar')
      const ics = appointmentsToIcs(
        rows.map(r => ({
          LocalId: r.id,
          Subject: r.title || 'Untitled',
          StartTime: new Date(r.due_at).toISOString(),
          DurationMinutes: 30,
          AllDay: isAllDay(r.due_at),
          Location: r.context,
          Details: r.body || undefined
        }))
      )
      writeFileSync(save.filePath, ics, 'utf8')
      return { ok: true, value: { filePath: save.filePath, count: rows.length } }
    })
  )

  ipcMain.handle(IpcChannels.CALENDAR_SYNC_WINDOWS, (_event, workspaces: unknown) =>
    guarded('sync with Windows Calendar', async () => {
      const scopeList = Array.isArray(workspaces) ? workspaces.filter((w): w is string => typeof w === 'string') : null
      const { syncWithWindowsCalendar } = await import('../calendar/windowsCalendar')
      const { upsertLocalCalendar } = await import('../calendar/icalStore')
      const res = await syncWithWindowsCalendar(scopeList, (tag, name, ics) =>
        upsertLocalCalendar(`local://${tag}`, name, ics)
      )
      if (res.ok) await announce()
      return res
    })
  )
}
