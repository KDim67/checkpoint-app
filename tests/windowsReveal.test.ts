import { describe, it, expect, vi, afterEach } from 'vitest'
import type { BrowserWindow } from 'electron'
import { setMainWindow, revealMainWindow } from '../src/main/windows'

function makeWindow(overrides: Partial<{ destroyed: boolean; minimized: boolean }> = {}) {
  const calls: string[] = []
  const win = {
    isDestroyed: vi.fn(() => overrides.destroyed ?? false),
    isMinimized: vi.fn(() => overrides.minimized ?? false),
    restore: vi.fn(() => { calls.push('restore') }),
    show: vi.fn(() => { calls.push('show') }),
    moveTop: vi.fn(() => { calls.push('moveTop') }),
    focus: vi.fn(() => { calls.push('focus') })
  } as unknown as BrowserWindow
  return { win, calls }
}

afterEach(() => {
  setMainWindow(null)
})

describe('revealMainWindow', () => {
  it('shows and focuses a window hidden to the system tray', () => {
    const { win, calls } = makeWindow({ minimized: false })
    setMainWindow(win)

    expect(revealMainWindow()).toBe(true)
    expect(calls).toEqual(['show', 'moveTop', 'focus'])
  })

  it('restores before showing and focusing a minimised window', () => {
    const { win, calls } = makeWindow({ minimized: true })
    setMainWindow(win)

    expect(revealMainWindow()).toBe(true)
    expect(calls).toEqual(['restore', 'show', 'moveTop', 'focus'])
  })

  it('returns false when there is no window or it was destroyed', () => {
    expect(revealMainWindow()).toBe(false)

    const { win, calls } = makeWindow({ destroyed: true })
    setMainWindow(win)
    expect(revealMainWindow()).toBe(false)
    expect(calls).toEqual([])
  })
})
