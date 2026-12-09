import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  clearClipboardHistory,
  closeDb,
  createClipboardSnippet,
  deleteClipboardItem,
  getClipboardHistory,
  initDb,
  recordClipboardCopy,
  restoreClipboardItem
} from '../src/main/db'
import { SyncService } from '../src/main/syncService'

// Clipboard Vault stays strictly local-only so secrets, 2FA codes, and private snippets never leave the machine.

const dirs: Record<'A' | 'B', string> = { A: '', B: '' }
const service = new SyncService()

const on = (machine: 'A' | 'B'): void => {
  closeDb()
  initDb(dirs[machine])
}

function sync(host: 'A' | 'B', client: 'A' | 'B'): void {
  on(host)
  const fromHost = service.getDatabasePayload()
  on(client)
  service.applyDatabasePayload(fromHost)
  const fromClient = service.getDatabasePayload()
  on(host)
  service.applyDatabasePayload(fromClient)
}

const contents = (): string[] => getClipboardHistory().map(c => c.content).sort()
const idOf = (content: string): string => {
  const copy = getClipboardHistory().find(c => c.content === content)
  if (!copy) throw new Error(`no clipboard copy holds "${content}"`)
  return copy.id
}

beforeEach(() => {
  dirs.A = mkdtempSync(join(tmpdir(), 'checkpoint-machine-a-'))
  dirs.B = mkdtempSync(join(tmpdir(), 'checkpoint-machine-b-'))
  on('A')
  recordClipboardCopy('a password that slipped through')
  recordClipboardCopy('meeting notes for thursday')
  createClipboardSnippet('a pinned snippet', 'kept')
})

afterEach(() => {
  closeDb()
  rmSync(dirs.A, { recursive: true, force: true })
  rmSync(dirs.B, { recursive: true, force: true })
})

describe('keeping Clipboard Vault strictly local across sync', () => {
  it('never exports clipboard items or copies them to another computer during sync', () => {
    on('A')
    expect(service.getDatabasePayload().clipboard_items).toEqual([])
    sync('A', 'B')
    on('B')
    expect(contents()).toEqual([])
  })

  it('ignores incoming clipboard items sent by an older peer build', () => {
    on('B')
    const base = service.getDatabasePayload()
    service.applyDatabasePayload({
      ...base,
      clipboard_items: [
        {
          id: 'legacy-clip-1',
          content: 'leaked-token-123',
          is_pinned: 1,
          label: 'legacy',
          created_at: Date.now()
        }
      ]
    })
    expect(contents()).toEqual([])
  })

  it('preserves local delete, clear, and undo behavior independently per machine', () => {
    on('A')
    deleteClipboardItem(idOf('a password that slipped through'))
    expect(contents()).toEqual(['a pinned snippet', 'meeting notes for thursday'])

    clearClipboardHistory()
    expect(contents()).toEqual(['a pinned snippet'])

    restoreClipboardItem('meeting notes for thursday', false, null)
    expect(contents()).toEqual(['a pinned snippet', 'meeting notes for thursday'])

    sync('A', 'B')
    on('B')
    expect(contents()).toEqual([])
  })
})
