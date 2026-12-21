/** LAN sync between machines, and applying what arrives */

import { app, ipcMain } from 'electron'
import { IpcChannels } from '../../shared/ipcChannels'
import { SyncService } from '../syncService'
import { z } from 'zod'
import { getSetting, setSetting } from '../db'
import { TURN_SETTING_KEYS, type TurnSettings } from '../../shared/iceConfig'
import { signalingPublishUrl } from '../../shared/signalingHost'

const syncService = new SyncService()

/** for the shutdown sweep */
export function stopSyncHost(): void {
  syncService.stopHost()
}
import type { SyncPayload } from '../../shared/types'
import { getConfigDir } from '../paths'
import path from 'path'
import fs from 'fs'

function resolveSyncFilePath(subDir: 'notes' | 'media', relPath: string): string {
  const base = path.resolve(getConfigDir(), subDir)
  const target = path.resolve(base, relPath)
  const rel = path.relative(base, target)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Invalid sync file path')
  }
  return target
}

const TurnInput = z.object({ url: z.string().max(2000), username: z.string().max(500), credential: z.string().max(2000) })

const SignalPublishInput = z.object({
  topic: z.string().regex(/^checkpoint-(sync|collab)-v\d+-[0-9a-f]{32}$/),
  title: z.string().regex(/^(hello|reply|offer|answer|refused):[A-Za-z0-9_-]{1,64}$/),
  body: z.string().min(1).max(32768)
})

const textSetting = (key: string): string => {
  const value = getSetting<unknown>(key, '')
  return typeof value === 'string' ? value : ''
}

export function registerSyncHandlers(): void {
  // the one secret the screen holds: webrtc runs there and needs the relay password to connect
  ipcMain.handle(IpcChannels.SYNC_GET_TURN_RELAY, (): Required<TurnSettings> => ({
    url: textSetting(TURN_SETTING_KEYS.url),
    username: textSetting(TURN_SETTING_KEYS.username),
    credential: textSetting(TURN_SETTING_KEYS.credential)
  }))

  ipcMain.handle(IpcChannels.SYNC_SET_TURN_RELAY, (_event, relay: unknown) => {
    const { url, username, credential } = TurnInput.parse(relay)
    setSetting(TURN_SETTING_KEYS.url, url.trim())
    setSetting(TURN_SETTING_KEYS.username, username.trim())
    setSetting(TURN_SETTING_KEYS.credential, credential.trim())
  })

  ipcMain.handle(IpcChannels.SYNC_SIGNALING_PUBLISH, async (_event, payload: unknown): Promise<{ status: number; error?: string }> => {
    const { topic, title, body } = SignalPublishInput.parse(payload)
    try {
      const res = await fetch(signalingPublishUrl(topic), {
        method: 'POST',
        headers: { Title: title, 'User-Agent': `Checkpoint/${app.getVersion()}` },
        body,
        signal: AbortSignal.timeout(15_000)
      })
      void res.body?.cancel().catch(() => {})
      return { status: res.status }
    } catch (err) {
      console.warn('[sync] Signaling publish failed:', err)
      return { status: 0, error: 'Could not reach the signalling server. Check your internet connection and try again.' }
    }
  })

  ipcMain.handle(IpcChannels.SYNC_START_HOST, (_event, port?: number) => {
    syncService.startHost(port, getConfigDir())
  })

  ipcMain.handle(IpcChannels.SYNC_STOP_HOST, () => {
    syncService.stopHost()
  })

  ipcMain.handle(IpcChannels.SYNC_CONNECT_AND_SYNC, async (_event, hostIp: string, port: number, pairingCode: string) => {
    return syncService.connectAndSync(hostIp, port, pairingCode, getConfigDir())
  })

  ipcMain.handle(IpcChannels.SYNC_GET_STATUS, () => {
    return syncService.getStatus()
  })

  ipcMain.handle(IpcChannels.SYNC_GET_DISCOVERED_PEERS, () => {
    return syncService.getDiscoveredPeers()
  })

  ipcMain.handle(IpcChannels.SYNC_GET_DB_PAYLOAD, () => {
    return syncService.getDatabasePayload()
  })

  ipcMain.handle(IpcChannels.SYNC_APPLY_DB_PAYLOAD, (_event, payload: SyncPayload) => {
    return syncService.applyDatabasePayload(payload)
  })

  ipcMain.handle(IpcChannels.SYNC_GET_FILE_INDEX, (_event, subDir: 'notes' | 'media') => {
    return syncService.getFileIndex(subDir, getConfigDir())
  })

  ipcMain.handle(IpcChannels.SYNC_READ_FILE_CHUNK, async (_event, subDir: 'notes' | 'media', relPath: string) => {
    const filePath = resolveSyncFilePath(subDir, relPath)
    if (!fs.existsSync(filePath)) return null
    return fs.readFileSync(filePath)
  })

  ipcMain.handle(IpcChannels.SYNC_WRITE_FILE_CHUNK, async (_event, subDir: 'notes' | 'media', relPath: string, buffer: ArrayBuffer, mtime?: number) => {
    const destPath = resolveSyncFilePath(subDir, relPath)
    const destDir = path.dirname(destPath)
    if (!fs.existsSync(destDir)) {
      fs.mkdirSync(destDir, { recursive: true })
    }
    fs.writeFileSync(destPath, Buffer.from(buffer))
    if (mtime) {
      const timeSecs = mtime / 1000
      fs.utimesSync(destPath, timeSecs, timeSecs)
    }
  })

  ipcMain.handle(IpcChannels.SYNC_DELETE_FILE, async (_event, subDir: 'notes' | 'media', relPath: string) => {
    const filePath = resolveSyncFilePath(subDir, relPath)
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }
  })

  // validated again here, the rows reach SQL through this handler whoever the caller is
  ipcMain.handle(IpcChannels.SYNC_APPLY_BOARD_BASELINE, async (
    _event,
    context: unknown,
    items: unknown,
    tags: unknown,
    itemTags: unknown,
    relations: unknown
  ) => {
    const { applyBoardBaselineTx } = await import('../db')
    const { normalizeCollabMessage } = await import('../../shared/collabProtocol')
    const baseline = normalizeCollabMessage({ type: 'board-baseline', context, items, tags, itemTags, relations })
    if (!baseline || baseline.type !== 'board-baseline') return
    return applyBoardBaselineTx(
      baseline.context,
      baseline.items,
      baseline.tags,
      baseline.itemTags,
      baseline.relations
    )
  })

  ipcMain.handle(IpcChannels.SYNC_APPLY_REMOTE_MUTATION, async (_event, mutation: unknown) => {
    const { applyRemoteMutationTx } = await import('../db')
    const { normalizeRemoteMutation } = await import('../../shared/collabProtocol')
    const safe = normalizeRemoteMutation(mutation)
    if (!safe) {
      console.warn('[sync] Dropped a remote mutation this build cannot apply.')
      return
    }
    return applyRemoteMutationTx(safe)
  })
}
