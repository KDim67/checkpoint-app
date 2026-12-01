import React from 'react'
import type { PeerPresenceState } from '../../lib/useCollabFollow'

interface CollabFollowBannerProps {
  followingPeer: PeerPresenceState | null
  onStop: () => void
}

function formatViewName(view?: string): string {
  if (!view) return 'Wall'
  switch (view) {
    case 'wall': return 'Wall'
    case 'kanban': return 'Kanban'
    case 'backlog': return 'Backlog'
    case 'notes': return 'Notes'
    case 'focus': return 'Focus'
    case 'calendar': return 'Calendar'
    case 'analytics': return 'Analytics'
    case 'gamedev': return 'Game Dev'
    default: return view.charAt(0).toUpperCase() + view.slice(1)
  }
}

export default function CollabFollowBanner({ followingPeer, onStop }: CollabFollowBannerProps) {
  if (!followingPeer) return null

  return (
    <div
      data-testid="collab-follow-banner"
      style={{
        position: 'fixed',
        top: '36px',
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 'var(--z-float)',
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        padding: '5px 12px',
        background: 'var(--color-surface-elevated)',
        border: `1.5px solid ${followingPeer.color}`,
        borderRadius: 'var(--radius-full)',
        boxShadow: 'var(--shadow-lg)',
        color: 'var(--color-text-base)',
        fontSize: 'var(--text-xs)',
        fontWeight: 'var(--weight-semibold)',
        pointerEvents: 'auto',
        animation: 'dropdown-in 150ms var(--ease-enter)'
      }}
      role="status"
      aria-live="polite"
    >
      <span
        style={{
          width: '8px',
          height: '8px',
          borderRadius: '50%',
          background: followingPeer.color,
          flexShrink: 0,
          boxShadow: `0 0 6px ${followingPeer.color}`
        }}
      />
      <span>
        Following <strong>{followingPeer.name}</strong> ({formatViewName(followingPeer.view)}
        {followingPeer.activity ? ` · ${followingPeer.activity}` : ''})
      </span>
      <span style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-muted)', fontWeight: 'var(--weight-normal)' }}>
        · Esc to stop
      </span>
      <button
        type="button"
        onClick={onStop}
        className="collab-follow-stop"
        title="Stop following (Escape)"
      >
        Stop
      </button>
    </div>
  )
}
