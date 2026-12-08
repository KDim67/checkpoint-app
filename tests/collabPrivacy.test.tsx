// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { formatCollabAudience, getPrivateCollabViewInfo, isSharedCollabView } from '../src/shared/collabPrivacy'
import CollabPrivateNotice from '../src/renderer/src/components/collab/CollabPrivateNotice'

afterEach(cleanup)

describe('Workspace sharing privacy boundaries', () => {
  it('allows only kanban, backlog, and wall as shared views and marks all 8 personal domains private', () => {
    for (const shared of ['kanban', 'backlog', 'wall']) {
      expect(isSharedCollabView(shared)).toBe(true)
    }
    for (const priv of ['calendar', 'clipboard', 'renewals', 'focus', 'analytics', 'log', 'notes', 'cheatsheets', 'settings']) {
      expect(isSharedCollabView(priv)).toBe(false)
      const info = getPrivateCollabViewInfo(priv)
      expect(info.label.length).toBeGreaterThan(0)
      expect(info.detail.length).toBeGreaterThan(0)
    }
  })

  it('formats collaborator audience cleanly for 0, 1, 2, or more peers', () => {
    expect(formatCollabAudience([])).toBe('the people you share with')
    expect(formatCollabAudience([{ id: '1', name: 'Bob' }])).toBe('Bob')
    expect(formatCollabAudience([{ id: '1', name: 'Bob' }, { id: '2', name: 'Alice' }])).toBe('Bob & Alice')
    expect(formatCollabAudience([
      { id: '1', name: 'Bob' },
      { id: '2', name: 'Alice' },
      { id: '3', name: 'Maya' }
    ])).toBe('Bob, Alice +1 more')
  })

  it('shows private-view notice on private tabs during active sharing and hides on shared tabs', () => {
    const onReturn = vi.fn()
    const roster = [{ id: 'p1', name: 'Bob' }, { id: 'p2', name: 'Alice' }]

    const { rerender } = render(
      <CollabPrivateNotice
        active
        activeView="kanban"
        sharedWorkspace="work"
        roster={roster}
        onReturnToShared={onReturn}
      />
    )
    expect(screen.queryByTestId('collab-private-view-notice')).toBeNull()

    rerender(
      <CollabPrivateNotice
        active
        activeView="calendar"
        sharedWorkspace="work"
        roster={roster}
        onReturnToShared={onReturn}
      />
    )
    const notice = screen.getByTestId('collab-private-view-notice')
    expect(notice.textContent).toContain("Calendar isn't shared with Bob & Alice")
    expect(notice.textContent).toContain('#work')

    fireEvent.click(screen.getByRole('button', { name: 'Shared board' }))
    expect(onReturn).toHaveBeenCalledTimes(1)

    // Dismissing hides on Calendar, then switching to Clipboard Vault shows the notice again
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss privacy notice' }))
    expect(screen.queryByTestId('collab-private-view-notice')).toBeNull()

    rerender(
      <CollabPrivateNotice
        active
        activeView="clipboard"
        sharedWorkspace="work"
        roster={roster}
        onReturnToShared={onReturn}
      />
    )
    expect(screen.getByTestId('collab-private-view-notice').textContent).toContain("Clipboard Vault isn't shared with Bob & Alice")
  })
})
