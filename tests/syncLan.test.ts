import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import net from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeDb, initDb, recordTombstone } from '../src/main/db'
import { SyncService } from '../src/main/syncService'

// the real host and client over a local socket; one database, so the sync is with itself and only the wire is tested

let dir: string
const host = new SyncService()
const client = new SyncService()

const freePort = (): Promise<number> => new Promise(resolve => {
  const probe = net.createServer()
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as net.AddressInfo
    probe.close(() => resolve(port))
  })
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'checkpoint-lan-'))
  initDb(dir)
})

afterEach(() => {
  host.stopHost()
  closeDb()
  rmSync(dir, { recursive: true, force: true })
})

describe('syncing over the local network', () => {
  it('pairs with the code the host shows and syncs over the encrypted channel to the end', async () => {
    const port = await freePort()
    host.startHost(port)
    const result = await client.connectAndSync('127.0.0.1', port, host.getStatus().pairingCode, dir)
    expect(result).toStrictEqual({ dbUpdates: 0, filesSynced: 0 })
    expect(client.getStatus().progress).toBe('Sync completed successfully!')
  })

  it('refuses a wrong code, and both sides say so', async () => {
    const port = await freePort()
    host.startHost(port)
    const wrong = host.getStatus().pairingCode === '000000' ? '111111' : '000000'
    await expect(client.connectAndSync('127.0.0.1', port, wrong, dir)).rejects.toThrow('The pairing code did not match.')
    expect(client.getStatus().progress).toBe('Authentication failed. Please verify pairing code.')
    await new Promise(resolve => setTimeout(resolve, 50))
    expect(host.getStatus().progress).toBe('Authentication failed: invalid code.')
  })

  it('syncs markdown notes bidirectionally, keeps newer edits, and respects note tombstones', async () => {
    const hostDir = mkdtempSync(join(tmpdir(), 'checkpoint-lan-host-'))
    const clientDir = mkdtempSync(join(tmpdir(), 'checkpoint-lan-client-'))
    try {
      const hostNotes = join(hostDir, 'notes')
      const clientNotes = join(clientDir, 'notes')
      mkdirSync(hostNotes, { recursive: true })
      mkdirSync(clientNotes, { recursive: true })

      writeFileSync(join(hostNotes, 'from-host.md'), '# Host Note\nhello', 'utf8')
      writeFileSync(join(clientNotes, 'from-client.md'), '# Client Note\nworld', 'utf8')

      // same filename edited on both sides: newer mtime wins
      writeFileSync(join(hostNotes, 'shared.md'), 'older host copy', 'utf8')
      writeFileSync(join(clientNotes, 'shared.md'), 'newer client copy', 'utf8')
      const olderSec = Math.floor(Date.now() / 1000) - 600
      const newerSec = Math.floor(Date.now() / 1000) - 10
      utimesSync(join(hostNotes, 'shared.md'), olderSec, olderSec)
      utimesSync(join(clientNotes, 'shared.md'), newerSec, newerSec)

      // tombstoned note is pruned instead of resurrected
      writeFileSync(join(hostNotes, 'deleted.md'), 'should be removed', 'utf8')
      recordTombstone('deleted.md', 'notes')

      const port = await freePort()
      host.startHost(port, hostDir)
      const result = await client.connectAndSync('127.0.0.1', port, host.getStatus().pairingCode, clientDir)

      expect(result.filesSynced).toBe(3)
      expect(readFileSync(join(clientNotes, 'from-host.md'), 'utf8')).toBe('# Host Note\nhello')
      expect(readFileSync(join(hostNotes, 'from-client.md'), 'utf8')).toBe('# Client Note\nworld')
      expect(readFileSync(join(hostNotes, 'shared.md'), 'utf8')).toBe('newer client copy')
      expect(existsSync(join(hostNotes, 'deleted.md'))).toBe(false)
      expect(existsSync(join(clientNotes, 'deleted.md'))).toBe(false)
    } finally {
      rmSync(hostDir, { recursive: true, force: true })
      rmSync(clientDir, { recursive: true, force: true })
    }
  })
})
