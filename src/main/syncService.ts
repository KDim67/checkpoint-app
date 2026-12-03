import net from 'net'
import dgram from 'dgram'
import fs from 'fs'
import path from 'path'
import os from 'os'
import crypto from 'crypto'
import { followContextRenames, getDb, liveContextSlugs, readContextList, replayContextRenames } from './db'
import type { SyncPayload } from '../shared/types'
import { filterSyncableSettings, isSyncableSettingKey } from '../shared/syncSettings'
import { SYNC_TCP_PORT } from '../shared/ports'
import { acceptSecure, connectSecure, HandshakeError, type SecureChannel } from './sync/secureChannel'
import { forgetSubscription, mergeSyncedSubscriptions, subscriptionsForSync, SUBSCRIPTIONS_TABLE } from './calendar/icalStore'

const DEFAULT_TCP_PORT = SYNC_TCP_PORT
const DEFAULT_UDP_PORT = 5740
const DISCOVERY_INTERVAL_MS = 5000

interface DiscoveredPeer {
  name: string
  ip: string
  port: number
  lastSeen: number
}

interface FileMetadata {
  relPath: string
  mtime: number
  size: number
  sha256: string
}

// in shared/types so preload and the collab coordinator share the wire format
type DatabasePayload = SyncPayload

/** low enough that guessing six digits is hopeless, high enough for a typo */
const MAX_AUTH_ATTEMPTS = 5
const MAX_NOTE_SYNC_BYTES = 10 * 1024 * 1024

interface SyncedNoteMessage {
  relPath: string
  mtime: number
  contentBase64: string
}

function safeNotePath(notesDir: string, relPath: string): string | null {
  if (!relPath || relPath.includes('\0') || relPath.includes('/') || relPath.includes('\\') || relPath.includes('..')) {
    return null
  }
  if (!relPath.toLowerCase().endsWith('.md')) return null
  const base = path.resolve(notesDir)
  const target = path.resolve(base, relPath)
  const rel = path.relative(base, target)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.includes(path.sep)) return null
  return target
}

/** secrets go only over local-network sync, main to main inside its encrypted channel; the screen relays internet sync */
export interface PayloadOptions {
  withSecrets?: boolean
}

export class SyncService {
  private tcpServer: net.Server | null = null
  private udpSocket: dgram.Socket | null = null
  private discoveryInterval: NodeJS.Timeout | null = null
  private clientSockets = new Set<net.Socket>()
  
  private tcpPort = DEFAULT_TCP_PORT
  private udpPort = DEFAULT_UDP_PORT
  private pairingCode = ''
  /** cleared when the host restarts */
  private failedAttempts = new Map<string, number>()
  private isServerActive = false
  private syncProgress = ''
  private isSyncing = false
  private hostDataPath: string | null = null
  
  private discoveredPeers: Map<string, DiscoveredPeer> = new Map()
  
  public getStatus() {
    return {
      active: this.isServerActive,
      port: this.tcpPort,
      pairingCode: this.pairingCode,
      progress: this.syncProgress,
      isSyncing: this.isSyncing
    }
  }

  public getDiscoveredPeers(): DiscoveredPeer[] {
    const now = Date.now()
    // drop peers not seen for 15s
    const list: DiscoveredPeer[] = []
    for (const [key, peer] of this.discoveredPeers.entries()) {
      if (now - peer.lastSeen < 15000) {
        list.push(peer)
      } else {
        this.discoveredPeers.delete(key)
      }
    }
    return list
  }

  /** CSPRNG: the code keys the signaling exchange and the socket HMAC; randomInt also avoids modulo bias */
  private generatePairingCode(): string {
    return crypto.randomInt(100000, 1000000).toString()
  }

  public startHost(port = DEFAULT_TCP_PORT, dataPath?: string): void {
    if (this.isServerActive) this.stopHost()

    this.tcpPort = port
    this.hostDataPath = dataPath ?? null
    this.pairingCode = this.generatePairingCode()
    // new code, clean slate: blocked callers were guessing a code that's gone
    this.failedAttempts.clear()
    this.syncProgress = 'Host started. Waiting for connections...'
    
    this.tcpServer = net.createServer((socket) => this.handleClientConnection(socket))
    this.tcpServer.listen(port, '0.0.0.0', () => {
      console.log(`[SyncService] TCP Server listening on port ${port}`)
    })

    this.startDiscovery()
    
    this.isServerActive = true
  }

  public stopHost(): void {
    if (this.discoveryInterval) {
      clearInterval(this.discoveryInterval)
      this.discoveryInterval = null
    }

    // force-close clients so tcpServer.close() resolves now
    for (const socket of this.clientSockets) {
      try { socket.destroy() } catch {}
    }
    this.clientSockets.clear()

    if (this.udpSocket) {
      try {
        this.udpSocket.close()
      } catch {}
      this.udpSocket = null
    }

    if (this.tcpServer) {
      try {
        this.tcpServer.close()
      } catch {}
      this.tcpServer = null
    }

    this.isServerActive = false
    this.pairingCode = ''
    this.hostDataPath = null
    this.syncProgress = 'Sync server stopped.'
    this.isSyncing = false
    console.log('[SyncService] Host stopped.')
  }

  private startDiscovery(): void {
    try {
      this.udpSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
      
      this.udpSocket.on('message', (msg, rinfo) => {
        try {
          const data = JSON.parse(msg.toString())
          if (data.type === 'checkpoint-discover' && data.name && data.port) {
            const peerKey = `${rinfo.address}:${data.port}`
            // skip ourselves
            if (rinfo.address === this.getLocalIp() && data.port === this.tcpPort) {
              return
            }
            this.discoveredPeers.set(peerKey, {
              name: data.name,
              ip: rinfo.address,
              port: data.port,
              lastSeen: Date.now()
            })
          }
        } catch {}
      })

      this.udpSocket.bind(this.udpPort, '0.0.0.0', () => {
        if (this.udpSocket) {
          this.udpSocket.setBroadcast(true)
        }
      })

      this.discoveryInterval = setInterval(() => {
        if (!this.udpSocket || !this.isServerActive) return

        // drop peers not seen for 15s
        const now = Date.now()
        for (const [key, peer] of this.discoveredPeers.entries()) {
          if (now - peer.lastSeen >= 15000) this.discoveredPeers.delete(key)
        }

        const broadcastData = JSON.stringify({
          type: 'checkpoint-discover',
          name: os.hostname(),
          port: this.tcpPort
        })
        const buffer = Buffer.from(broadcastData)
        try {
          this.udpSocket.send(buffer, 0, buffer.length, this.udpPort, '255.255.255.255')
        } catch (err) {
          console.error('[SyncService] UDP broadcast failed:', err)
        }
      }, DISCOVERY_INTERVAL_MS)

    } catch (err) {
      console.error('[SyncService] Failed to initialize UDP Discovery:', err)
    }
  }

  private getLocalIp(): string {
    const interfaces = os.networkInterfaces()
    for (const name of Object.keys(interfaces)) {
      for (const iface of interfaces[name] || []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          return iface.address
        }
      }
    }
    return '127.0.0.1'
  }

  public getFileIndex(subDir: 'notes' | 'media', dataPath: string): FileMetadata[] {
    const targetDir = path.join(dataPath, subDir)
    if (!fs.existsSync(targetDir)) return []

    const list: FileMetadata[] = []
    const files = fs.readdirSync(targetDir)
    for (const file of files) {
      const filePath = path.join(targetDir, file)
      const stat = fs.statSync(filePath)
      if (stat.isFile()) {
        const fileBuffer = fs.readFileSync(filePath)
        const hash = crypto.createHash('sha256').update(fileBuffer).digest('hex')
        list.push({
          relPath: file,
          mtime: stat.mtimeMs,
          size: stat.size,
          sha256: hash
        })
      }
    }
    return list
  }

  public getDatabasePayload(options: PayloadOptions = {}): DatabasePayload {
    const db = getDb()
    
    // cast at the query, the only place the row shape is known
    const items = db.prepare('SELECT * FROM items').all() as SyncPayload['items']
    const tags = db.prepare('SELECT * FROM tags').all() as SyncPayload['tags']
    const item_tags = db.prepare('SELECT * FROM item_tags').all() as SyncPayload['item_tags']
    const relations = db.prepare('SELECT * FROM relations').all() as SyncPayload['relations']
    
    // drops credentials and machine-specific settings, see shared/syncSettings
    const rawSettings = db.prepare('SELECT * FROM app_settings').all() as { key: string, value: string }[]
    const app_settings = filterSyncableSettings(rawSettings)
    
    const focus_sessions = db.prepare('SELECT * FROM focus_sessions').all() as SyncPayload['focus_sessions']
    const clipboard_items = db.prepare('SELECT * FROM clipboard_items').all() as SyncPayload['clipboard_items']
    const tombstones = db.prepare('SELECT * FROM sync_tombstones').all() as SyncPayload['tombstones']
    const renewals = db.prepare('SELECT * FROM renewals').all() as NonNullable<SyncPayload['renewals']>
    const context_renames = db.prepare('SELECT * FROM context_renames').all() as NonNullable<SyncPayload['context_renames']>

    return {
      items,
      tags,
      item_tags,
      relations,
      app_settings,
      focus_sessions,
      clipboard_items,
      tombstones,
      renewals,
      context_renames,
      ...(options.withSecrets ? { calendar_subscriptions: subscriptionsForSync() } : {})
    }
  }

  // one transaction
  public applyDatabasePayload(payload: DatabasePayload, options: PayloadOptions = {}): { pulledNewerCount: number } {
    const db = getDb()
    let pulledNewerCount = 0

    db.transaction(() => {
      // what this machine had before anything lands, so a stale name coming in can be told from a live one
      const liveBefore = liveContextSlugs(db)
      const listBefore = readContextList(db)

      // renames first, so this machine's own rows carry the new name before the other side's arrive
      replayContextRenames(db, payload.context_renames)

      const tombstones = payload.tombstones || []
      const insertTombstoneStmt = db.prepare(
        'INSERT OR REPLACE INTO sync_tombstones (id, table_name, deleted_at) VALUES (?, ?, ?)'
      )
      
      for (const tomb of tombstones) {
        insertTombstoneStmt.run(tomb.id, tomb.table_name, tomb.deleted_at)
        
        if (tomb.table_name === 'items') {
          db.prepare('DELETE FROM items WHERE id = ?').run(tomb.id)
        } else if (tomb.table_name === 'tags') {
          db.prepare('DELETE FROM tags WHERE id = ?').run(tomb.id)
        } else if (tomb.table_name === 'relations') {
          db.prepare('DELETE FROM relations WHERE id = ?').run(tomb.id)
        } else if (tomb.table_name === 'renewals') {
          db.prepare('DELETE FROM renewals WHERE id = ?').run(tomb.id)
        } else if (tomb.table_name === 'clipboard_items') {
          db.prepare('DELETE FROM clipboard_items WHERE id = ?').run(tomb.id)
        } else if (tomb.table_name === SUBSCRIPTIONS_TABLE) {
          forgetSubscription(tomb.id)
        }
      }

      // local tombstones guard the inserts
      const localTombstones = new Set(
        (db.prepare('SELECT id FROM sync_tombstones').all() as { id: string }[]).map(t => t.id)
      )

      // items: last write wins
      const items = payload.items || []
      const stmtGetItem = db.prepare('SELECT updated_at FROM items WHERE id = ?')
      const stmtInsertItem = db.prepare(`
        INSERT INTO items (id, type, context, title, body, status, priority, position, created_at, updated_at, due_at, metadata)
        VALUES (@id, @type, @context, @title, @body, @status, @priority, @position, @created_at, @updated_at, @due_at, @metadata)
      `)
      const stmtUpdateItem = db.prepare(`
        UPDATE items SET 
          type = @type, context = @context, title = @title, body = @body, status = @status,
          priority = @priority, position = @position, created_at = @created_at,
          updated_at = @updated_at, due_at = @due_at, metadata = @metadata
        WHERE id = @id
      `)

      for (const item of items) {
        if (localTombstones.has(item.id)) continue // deleted locally

        const local = stmtGetItem.get(item.id) as { updated_at: number } | undefined
        if (!local) {
          stmtInsertItem.run(item)
          pulledNewerCount++
        } else if (item.updated_at > local.updated_at) {
          stmtUpdateItem.run(item)
          pulledNewerCount++
        }
      }

      // renewals: last write wins, as items; an older peer sends none and that changes nothing here
      const stmtGetRenewal = db.prepare('SELECT updated_at FROM renewals WHERE id = ?')
      const stmtUpsertRenewal = db.prepare(`
        INSERT INTO renewals (id, context, title, body, status, created_at, updated_at, metadata)
        VALUES (@id, @context, @title, @body, @status, @created_at, @updated_at, @metadata)
        ON CONFLICT(id) DO UPDATE SET
          context = excluded.context, title = excluded.title, body = excluded.body, status = excluded.status,
          created_at = excluded.created_at, updated_at = excluded.updated_at, metadata = excluded.metadata
      `)
      for (const renewal of payload.renewals || []) {
        if (!renewal || typeof renewal.id !== 'string' || localTombstones.has(renewal.id)) continue
        const local = stmtGetRenewal.get(renewal.id) as { updated_at: number } | undefined
        if (local && !(renewal.updated_at > local.updated_at)) continue
        stmtUpsertRenewal.run({
          id: renewal.id,
          context: String(renewal.context ?? ''),
          title: String(renewal.title ?? ''),
          body: String(renewal.body ?? ''),
          status: renewal.status === 'cancelled' ? 'cancelled' : 'active',
          created_at: Number(renewal.created_at) || Date.now(),
          updated_at: Number(renewal.updated_at) || Date.now(),
          metadata: String(renewal.metadata ?? '{}')
        })
        pulledNewerCount++
      }

      // links arrive only over the encrypted local channel; one handed in any other way is ignored
      if (options.withSecrets) pulledNewerCount += mergeSyncedSubscriptions(payload.calendar_subscriptions, localTombstones)

      // tags: insert or update color
      const tags = payload.tags || []
      const stmtGetTag = db.prepare('SELECT id FROM tags WHERE id = ?')
      const stmtInsertTag = db.prepare('INSERT INTO tags (id, name, color) VALUES (@id, @name, @color)')
      const stmtUpdateTag = db.prepare('UPDATE tags SET name = @name, color = @color WHERE id = @id')

      for (const tag of tags) {
        if (localTombstones.has(tag.id)) continue
        const local = stmtGetTag.get(tag.id)
        if (!local) {
          // tag names are unique
          const nameConflict = db.prepare('SELECT id FROM tags WHERE name = ?').get(tag.name)
          if (!nameConflict) {
            stmtInsertTag.run(tag)
          }
        } else {
          stmtUpdateTag.run(tag)
        }
      }

      // item_tags: merge only
      const item_tags = payload.item_tags || []
      const stmtInsertItemTag = db.prepare('INSERT OR IGNORE INTO item_tags (item_id, tag_id) VALUES (?, ?)')
      for (const it of item_tags) {
        // both item and tag must exist locally
        const itemExists = db.prepare('SELECT id FROM items WHERE id = ?').get(it.item_id)
        const tagExists = db.prepare('SELECT id FROM tags WHERE id = ?').get(it.tag_id)
        if (itemExists && tagExists) {
          stmtInsertItemTag.run(it.item_id, it.tag_id)
        }
      }

      const relations = payload.relations || []
      const stmtInsertRelation = db.prepare(
        'INSERT OR IGNORE INTO relations (id, from_id, to_id, type) VALUES (@id, @from_id, @to_id, @type)'
      )
      for (const rel of relations) {
        if (localTombstones.has(rel.id)) continue
        const fromExists = db.prepare('SELECT id FROM items WHERE id = ?').get(rel.from_id)
        const toExists = db.prepare('SELECT id FROM items WHERE id = ?').get(rel.to_id)
        if (fromExists && toExists) {
          stmtInsertRelation.run(rel)
        }
      }

      // settings re-filtered on the way in: older peers still send backup paths and window geometry
      const settings = payload.app_settings || []
      const stmtSetSetting = db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)')
      for (const s of settings) {
        if (!isSyncableSettingKey(s.key)) continue
        stmtSetSetting.run(s.key, s.value)
      }

      // focus sessions: merge new
      const focus = payload.focus_sessions || []
      const stmtInsertFocus = db.prepare(`
        INSERT OR IGNORE INTO focus_sessions (id, context, duration_ms, completed_at, notes, tasks_json)
        VALUES (@id, @context, @duration_ms, @completed_at, @notes, @tasks_json)
      `)
      for (const f of focus) {
        stmtInsertFocus.run(f)
      }

      // clipboard items: merge history, a copy deleted on either side stays deleted
      const clip = payload.clipboard_items || []
      const stmtInsertClip = db.prepare(`
        INSERT OR IGNORE INTO clipboard_items (id, content, is_pinned, label, created_at)
        VALUES (@id, @content, @is_pinned, @label, @created_at)
      `)
      for (const c of clip) {
        if (localTombstones.has(c.id)) continue
        stmtInsertClip.run(c)
      }

      // a machine that hadn't heard of a rename sent its rows, settings and list under the old name
      followContextRenames(db, liveBefore, listBefore)
    })()

    return { pulledNewerCount }
  }

  private handleClientConnection(socket: net.Socket): void {
    console.log(`[SyncService] Client connected from ${socket.remoteAddress}`)

    // each connection is one guess at six digits, so an address is ignored after a few misses until a new code
    const origin = socket.remoteAddress ?? 'unknown'
    if ((this.failedAttempts.get(origin) ?? 0) >= MAX_AUTH_ATTEMPTS) {
      this.syncProgress = `Refused ${origin}: too many failed codes.`
      socket.destroy()
      return
    }

    // tracked so stopHost() can force-close it
    this.clientSockets.add(socket)
    socket.once('close', () => this.clientSockets.delete(socket))

    this.isSyncing = true
    this.syncProgress = 'Computer connected. Checking the pairing code...'

    acceptSecure(socket, this.pairingCode).then(channel => {
      this.failedAttempts.delete(origin)
      this.syncProgress = 'Pairing code confirmed. Exchanging data over an encrypted connection...'
      channel.onClose(error => {
        this.isSyncing = false
        if (error) this.syncProgress = `Sync error: ${error.message}`
      })
      channel.onLine(line => {
        if (line.startsWith('sync-request')) {
          this.syncProgress = 'Syncing database payload...'
          channel.send(`sync-db-payload:${JSON.stringify(this.getDatabasePayload({ withSecrets: true }))}`)
        } else if (line.startsWith('sync-db-payload:')) {
          try {
            const payload = JSON.parse(line.substring('sync-db-payload:'.length))
            const result = this.applyDatabasePayload(payload, { withSecrets: true })
            channel.send(`sync-db-applied:${result.pulledNewerCount}`)
            this.syncProgress = 'Database merged successfully. Syncing notes...'
            const tombstones = this.getNoteTombstones()
            let hostNotes: FileMetadata[] = []
            if (this.hostDataPath) {
              this.pruneTombstonedNotes(this.hostDataPath, tombstones)
              hostNotes = this.getNotesIndex(this.hostDataPath, tombstones)
            }
            channel.send(`notes-index:${JSON.stringify(hostNotes)}`)
          } catch {
            channel.send('sync-error:failed to merge database')
            channel.end()
            this.isSyncing = false
          }
        } else if (line.startsWith('notes-want:')) {
          if (!this.hostDataPath) return
          try {
            const wanted = JSON.parse(line.substring('notes-want:'.length)) as unknown
            if (!Array.isArray(wanted)) return
            const tombstones = this.getNoteTombstones()
            const notesDir = path.join(this.hostDataPath, 'notes')
            for (const entry of wanted) {
              if (typeof entry !== 'string' || tombstones.has(entry)) continue
              const target = safeNotePath(notesDir, entry)
              if (!target || !fs.existsSync(target)) continue
              const stat = fs.statSync(target)
              if (!stat.isFile() || stat.size > MAX_NOTE_SYNC_BYTES) continue
              const msg: SyncedNoteMessage = {
                relPath: entry,
                mtime: stat.mtimeMs,
                contentBase64: fs.readFileSync(target).toString('base64')
              }
              channel.send(`notes-file:${JSON.stringify(msg)}`)
            }
          } catch (err) {
            console.error('[SyncService] Failed to send requested notes:', err)
          }
        } else if (line.startsWith('notes-file:')) {
          if (!this.hostDataPath) return
          try {
            const msg = JSON.parse(line.substring('notes-file:'.length)) as Partial<SyncedNoteMessage>
            if (typeof msg.relPath === 'string' && typeof msg.contentBase64 === 'string') {
              const tombstones = this.getNoteTombstones()
              this.writeSyncedNote(this.hostDataPath, msg.relPath, msg.contentBase64, typeof msg.mtime === 'number' ? msg.mtime : Date.now(), tombstones)
            }
          } catch (err) {
            console.error('[SyncService] Failed to save incoming note:', err)
          }
        } else if (line === 'notes-sync-done') {
          this.syncProgress = 'Sync complete!'
          this.isSyncing = false
          channel.send('sync-complete')
          channel.end()
        }
      })
    }).catch((error: unknown) => {
      this.isSyncing = false
      const reason = error instanceof HandshakeError ? error.reason : 'closed'
      if (reason === 'wrong-code') {
        const failures = (this.failedAttempts.get(origin) ?? 0) + 1
        this.failedAttempts.set(origin, failures)
        this.syncProgress = failures >= MAX_AUTH_ATTEMPTS
          ? `Authentication failed. ${origin} is now blocked until the host restarts.`
          : 'Authentication failed: invalid code.'
      } else if (reason === 'timeout') {
        // an older version waits for a challenge this one no longer sends
        this.syncProgress = "A computer connected but didn't finish pairing. If it runs an older Checkpoint, update it to sync."
      } else {
        this.syncProgress = `Sync stopped: ${error instanceof Error ? error.message : String(error)}`
      }
    })
  }

  public connectAndSync(hostIp: string, port: number, pairingCode: string, dataPath: string): Promise<{ dbUpdates: number; filesSynced: number }> {
    return new Promise((resolve, reject) => {
      this.isSyncing = true
      this.syncProgress = `Connecting to peer at ${hostIp}:${port}...`

      const socket = net.createConnection(port, hostIp)
      let dbUpdates = 0
      let filesSynced = 0
      let done = false
      const finish = (error: Error | null): void => {
        if (done) return
        done = true
        this.isSyncing = false
        if (error) reject(error)
        else resolve({ dbUpdates, filesSynced })
      }

      // give up if the peer goes silent for 30s
      socket.setTimeout(30000)
      socket.on('timeout', () => {
        console.warn('[SyncService] Sync socket timed out after 30s')
        this.syncProgress = 'Sync connection timed out.'
        socket.destroy()
        finish(new Error('Sync connection timed out'))
      })

      connectSecure(socket, pairingCode).then(channel => {
        this.syncProgress = 'Pairing code confirmed. Fetching host database over an encrypted connection...'
        channel.onClose(error => {
          if (error) this.syncProgress = `Sync error: ${error.message}`
          finish(error ?? new Error('The other computer closed the connection before the sync finished.'))
        })
        channel.onLine(async line => {
          if (line.startsWith('sync-db-payload:')) {
            try {
              const payload = JSON.parse(line.substring('sync-db-payload:'.length))

              // bidirectional: apply theirs, then send ours back
              const result = this.applyDatabasePayload(payload, { withSecrets: true })
              dbUpdates += result.pulledNewerCount
              channel.send(`sync-db-payload:${JSON.stringify(this.getDatabasePayload({ withSecrets: true }))}`)

              this.syncProgress = `Database merge: integrated ${result.pulledNewerCount} updates.`
            } catch (err) {
              console.error('[SyncService] Client merge failed:', err)
              socket.destroy()
              finish(err instanceof Error ? err : new Error(String(err)))
            }
          } else if (line.startsWith('sync-db-applied:')) {
            this.syncProgress = 'Notes sync in progress...'
          } else if (line.startsWith('notes-index:')) {
            try {
              const hostIndex = JSON.parse(line.substring('notes-index:'.length)) as FileMetadata[]
              filesSynced += this.syncNotesFiles(channel, Array.isArray(hostIndex) ? hostIndex : [], dataPath)
            } catch (err) {
              console.error('[SyncService] Notes folder sync failed:', err)
            }
            channel.send('notes-sync-done')
          } else if (line.startsWith('notes-file:')) {
            try {
              const msg = JSON.parse(line.substring('notes-file:'.length)) as Partial<SyncedNoteMessage>
              if (typeof msg.relPath === 'string' && typeof msg.contentBase64 === 'string') {
                const tombstones = this.getNoteTombstones()
                if (this.writeSyncedNote(dataPath, msg.relPath, msg.contentBase64, typeof msg.mtime === 'number' ? msg.mtime : Date.now(), tombstones)) {
                  filesSynced++
                }
              }
            } catch (err) {
              console.error('[SyncService] Failed to save host note:', err)
            }
          } else if (line === 'notes-sync-done') {
            channel.send('notes-sync-done')
          } else if (line === 'sync-complete') {
            this.syncProgress = 'Sync completed successfully!'
            finish(null)
            socket.destroy()
          } else if (line.startsWith('sync-error:')) {
            this.syncProgress = "The other computer couldn't merge this one's data."
            socket.destroy()
            finish(new Error(line.substring('sync-error:'.length)))
          }
        })
        channel.send('sync-request')
      }).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        const reason = error instanceof HandshakeError ? error.reason : 'closed'
        this.syncProgress = reason === 'wrong-code'
          ? 'Authentication failed. Please verify pairing code.'
          : reason === 'closed' ? `Connection error: ${message}` : message
        finish(error instanceof Error ? error : new Error(message))
      })
    })
  }

  private getNoteTombstones(): Set<string> {
    const db = getDb()
    const rows = db.prepare("SELECT id FROM sync_tombstones WHERE table_name = 'notes'").all() as { id: string }[]
    const set = new Set<string>()
    for (const row of rows) {
      if (typeof row.id === 'string' && row.id) {
        set.add(row.id.endsWith('.md') ? row.id : `${row.id}.md`)
      }
    }
    return set
  }

  private pruneTombstonedNotes(dataPath: string, tombstones: Set<string>): void {
    if (tombstones.size === 0) return
    const notesDir = path.join(dataPath, 'notes')
    if (!fs.existsSync(notesDir)) return
    for (const relPath of tombstones) {
      const target = safeNotePath(notesDir, relPath)
      if (target && fs.existsSync(target)) {
        try { fs.unlinkSync(target) } catch {}
      }
    }
  }

  private getNotesIndex(dataPath: string, tombstones: Set<string>): FileMetadata[] {
    return this.getFileIndex('notes', dataPath).filter(
      f => f.relPath.toLowerCase().endsWith('.md') && f.size <= MAX_NOTE_SYNC_BYTES && !tombstones.has(f.relPath)
    )
  }

  private writeSyncedNote(dataPath: string, relPath: string, contentBase64: string, mtime: number, tombstones: Set<string>): boolean {
    if (tombstones.has(relPath)) return false
    const notesDir = path.join(dataPath, 'notes')
    const target = safeNotePath(notesDir, relPath)
    if (!target) return false
    const buf = Buffer.from(contentBase64, 'base64')
    if (buf.length > MAX_NOTE_SYNC_BYTES) return false
    if (!fs.existsSync(notesDir)) fs.mkdirSync(notesDir, { recursive: true })
    fs.writeFileSync(target, buf)
    if (Number.isFinite(mtime) && mtime > 0) {
      const timeSecs = mtime / 1000
      try { fs.utimesSync(target, timeSecs, timeSecs) } catch {}
    }
    return true
  }

  private syncNotesFiles(channel: SecureChannel, hostIndex: FileMetadata[], dataPath: string): number {
    const tombstones = this.getNoteTombstones()
    this.pruneTombstonedNotes(dataPath, tombstones)
    const clientIndex = this.getNotesIndex(dataPath, tombstones)
    const clientByPath = new Map(clientIndex.map(f => [f.relPath, f]))
    const hostByPath = new Map(hostIndex.map(f => [f.relPath, f]))

    const wantedFromHost: string[] = []
    for (const remote of hostIndex) {
      if (!remote || typeof remote.relPath !== 'string' || !remote.relPath.toLowerCase().endsWith('.md')) continue
      if (tombstones.has(remote.relPath) || remote.size > MAX_NOTE_SYNC_BYTES) continue
      const local = clientByPath.get(remote.relPath)
      if (!local || (local.sha256 !== remote.sha256 && remote.mtime > local.mtime)) {
        wantedFromHost.push(remote.relPath)
      }
    }
    if (wantedFromHost.length > 0) {
      channel.send(`notes-want:${JSON.stringify(wantedFromHost)}`)
    }

    let pushed = 0
    const notesDir = path.join(dataPath, 'notes')
    for (const local of clientIndex) {
      const remote = hostByPath.get(local.relPath)
      if (!remote || (local.sha256 !== remote.sha256 && local.mtime > remote.mtime)) {
        const target = safeNotePath(notesDir, local.relPath)
        if (!target || !fs.existsSync(target)) continue
        const msg: SyncedNoteMessage = {
          relPath: local.relPath,
          mtime: local.mtime,
          contentBase64: fs.readFileSync(target).toString('base64')
        }
        channel.send(`notes-file:${JSON.stringify(msg)}`)
        pushed++
      }
    }
    return pushed
  }
}
