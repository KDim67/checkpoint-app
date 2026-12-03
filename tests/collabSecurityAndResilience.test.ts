// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const applyRemoteMutation = vi.fn().mockResolvedValue(undefined)
const saveBoardConfig = vi.fn().mockResolvedValue(undefined)

vi.mock('../src/renderer/src/data/sync', () => ({
  getDbPayload: vi.fn().mockResolvedValue({ items: [], tags: [], item_tags: [], relations: [], tombstones: [] }),
  applyBoardBaseline: vi.fn().mockResolvedValue(undefined),
  applyRemoteMutation: (...args: unknown[]) => applyRemoteMutation(...args),
  getTurnRelay: vi.fn().mockResolvedValue({ url: '', username: '', credential: '' })
}))

vi.mock('../src/renderer/src/lib/boardConfig', () => ({
  BOARD_CONFIG_EVENT: 'board-config-written',
  loadBoardConfig: vi.fn().mockResolvedValue({ columns: [{ id: 'open', name: 'Open' }] }),
  saveBoardConfig: (...args: unknown[]) => saveBoardConfig(...args)
}))

vi.mock('../src/renderer/src/data/settings', () => ({
  getSetting: vi.fn().mockResolvedValue(null),
  setSetting: vi.fn().mockResolvedValue(undefined)
}))

import { WebRTCCollaborationCoordinator } from '../src/renderer/src/lib/webrtcCollaboration'
import { FrameAssembler } from '../src/renderer/src/lib/webrtcTransport'
import { BOARD_CONFIG_EVENT } from '../src/renderer/src/lib/boardConfig'

type Listener = (...args: unknown[]) => void

class FakePeerConnection {
  connectionState: RTCPeerConnectionState = 'new'
  iceConnectionState: RTCIceConnectionState = 'new'
  closed = false
  private listeners = new Map<string, Set<Listener>>()

  addEventListener(type: string, fn: Listener): void {
    const set = this.listeners.get(type) ?? new Set()
    set.add(fn)
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn)
  }

  emit(type: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn()
  }

  close(): void {
    this.closed = true
  }
}

class FakeChannel {
  readyState: RTCDataChannelState = 'open'
  bufferedAmount = 0
  sent: string[] = []
  send(data: string): void {
    this.sent.push(data)
  }
  close(): void {
    this.readyState = 'closed'
  }
  addEventListener(): void {}
  removeEventListener(): void {}
}

type CoordinatorInternals = {
  links: Map<string, {
    id: string
    pc: FakePeerConnection
    channel: FakeChannel | null
    assembler: FrameAssembler
    name: string
    install: string
    queue: Promise<void>
    open: boolean
  }>
  signalingRoom: string
  ended: boolean
  openLink: (id: string, install?: string) => { pc: FakePeerConnection; open: boolean; channel: FakeChannel | null }
  handleIncomingMessage: (link: unknown, msg: unknown) => Promise<void>
  acceptGuest: (guest: string, details: string, answer: (d: string) => Promise<void>) => Promise<void>
  handleLocalMutation: (e: Event) => void
  handleLocalBoardConfig: (e: Event) => void
}

describe('Share collaboration read-only enforcement and host resilience', () => {
  const OriginalRTCPeerConnection = globalThis.RTCPeerConnection

  beforeEach(() => {
    vi.clearAllMocks()
    // @ts-expect-error minimal test double for RTCPeerConnection
    globalThis.RTCPeerConnection = FakePeerConnection
  })

  afterEach(() => {
    globalThis.RTCPeerConnection = OriginalRTCPeerConnection
  })

  function makeCoordinator(isHost: boolean, mode: 'collaborative' | 'readonly' = 'collaborative') {
    const onError = vi.fn()
    const onProgress = vi.fn()
    const onMode = vi.fn()
    const onPeerLeft = vi.fn()
    const coord = new WebRTCCollaborationCoordinator({
      pairingCode: '123456',
      isHost,
      context: 'work',
      mode,
      onProgress,
      onConnect: vi.fn(),
      onDisconnect: vi.fn(),
      onError,
      onMode,
      onPeerLeft,
      onResolveBaseline: async () => ({ action: 'replace' })
    })
    return { coord, raw: coord as unknown as CoordinatorInternals, onError, onProgress, onMode, onPeerLeft }
  }

  const validMutation = {
    type: 'updateItem' as const,
    item: {
      id: 'card-1',
      type: 'card' as const,
      context: 'work',
      title: 'Updated title',
      body: '',
      status: 'open',
      priority: 1 as const,
      position: 0,
      created_at: 1000,
      updated_at: 2000,
      due_at: null,
      metadata: '{}'
    }
  }

  it('drops guest db-mutation-event and board-config on a read-only host, but applies them in collaborative mode', async () => {
    const { coord, raw } = makeCoordinator(true, 'readonly')
    raw.ended = false
    const guestA = {
      id: 'g1',
      pc: new FakePeerConnection(),
      channel: new FakeChannel(),
      assembler: new FrameAssembler(),
      name: 'Guest A',
      install: 'i1',
      queue: Promise.resolve(),
      open: true
    }
    const guestB = {
      id: 'g2',
      pc: new FakePeerConnection(),
      channel: new FakeChannel(),
      assembler: new FrameAssembler(),
      name: 'Guest B',
      install: 'i2',
      queue: Promise.resolve(),
      open: true
    }
    raw.links.set('g1', guestA)
    raw.links.set('g2', guestB)

    await raw.handleIncomingMessage(guestA, {
      type: 'db-mutation-event',
      mutation: validMutation
    })
    await raw.handleIncomingMessage(guestA, {
      type: 'board-config',
      context: 'work',
      board: { columns: [{ id: 'hacked', name: 'Hacked' }] }
    })

    expect(applyRemoteMutation).not.toHaveBeenCalled()
    expect(saveBoardConfig).not.toHaveBeenCalled()
    expect(guestB.channel?.sent).toHaveLength(0)

    // switching to collaborative mode allows the exact same payloads through
    await coord.setMode('collaborative')
    await raw.handleIncomingMessage(guestA, {
      type: 'db-mutation-event',
      mutation: validMutation
    })
    await raw.handleIncomingMessage(guestA, {
      type: 'board-config',
      context: 'work',
      board: { columns: [{ id: 'open', name: 'Open' }] }
    })

    expect(applyRemoteMutation).toHaveBeenCalledTimes(1)
    expect(saveBoardConfig).toHaveBeenCalledTimes(1)
  })

  it('updates guest internal mode on mode-change and blocks outgoing local mutations in readonly', async () => {
    const { raw, onMode } = makeCoordinator(false, 'collaborative')
    raw.ended = false
    const hostChannel = new FakeChannel()
    const hostLink = {
      id: 'host',
      pc: new FakePeerConnection(),
      channel: hostChannel,
      assembler: new FrameAssembler(),
      name: 'Host',
      install: 'h1',
      queue: Promise.resolve(),
      open: true
    }
    raw.links.set('host', hostLink)

    await raw.handleIncomingMessage(hostLink, { type: 'mode-change', mode: 'readonly' })
    expect(onMode).toHaveBeenCalledWith('readonly')

    raw.handleLocalMutation(new CustomEvent('db-mutation', { detail: validMutation }))
    raw.handleLocalBoardConfig(new CustomEvent(BOARD_CONFIG_EVENT, {
      detail: { context: 'work', board: { columns: [{ id: 'open', name: 'Open' }] } }
    }))
    await new Promise(r => setTimeout(r, 0))

    expect(hostChannel.sent).toHaveLength(0)

    // once host restores collaborative mode, local mutations broadcast again
    await raw.handleIncomingMessage(hostLink, { type: 'mode-change', mode: 'collaborative' })
    raw.handleLocalMutation(new CustomEvent('db-mutation', { detail: validMutation }))
    await new Promise(r => setTimeout(r, 0))
    expect(hostChannel.sent).toHaveLength(1)
  })

  it('keeps the host session alive when one guest ICE connection or offer fails, but errors out on a guest', async () => {
    const { raw: hostRaw, onError: hostOnError, onProgress: hostOnProgress } = makeCoordinator(true, 'collaborative')
    hostRaw.ended = false
    hostRaw.signalingRoom = 'room-1'

    const badGuest = hostRaw.openLink('guest-bad')
    const goodGuest = hostRaw.openLink('guest-good')
    goodGuest.open = true

    // trigger ICE failure on one guest
    badGuest.pc.connectionState = 'failed'
    badGuest.pc.emit('connectionstatechange')

    expect(hostOnError).not.toHaveBeenCalled()
    expect(hostRaw.links.has('guest-bad')).toBe(false)
    expect(hostRaw.links.has('guest-good')).toBe(true)
    expect(hostOnProgress).toHaveBeenCalledWith('A peer could not connect. The same passcode still works.')

    // malformed offer from another guest also does not tear down the host
    await hostRaw.acceptGuest('guest-malformed', 'not-json', vi.fn())
    expect(hostOnError).not.toHaveBeenCalled()
    expect(hostRaw.links.has('guest-good')).toBe(true)

    // on a guest, losing the host connection cleans up and fires onError
    const { raw: guestRaw, onError: guestOnError } = makeCoordinator(false, 'collaborative')
    guestRaw.ended = false
    const toHost = guestRaw.openLink('host')
    toHost.pc.connectionState = 'failed'
    toHost.pc.emit('connectionstatechange')

    expect(guestOnError).toHaveBeenCalledTimes(1)
    expect(guestRaw.ended).toBe(true)
    expect(toHost.pc.closed).toBe(true)
  })
})
