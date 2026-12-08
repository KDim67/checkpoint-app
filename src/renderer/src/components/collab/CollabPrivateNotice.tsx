import React, { useEffect, useState } from 'react'
import { ArrowRight, Lock, X } from 'lucide-react'
import { formatCollabAudience, getPrivateCollabViewInfo, isSharedCollabView } from '../../../../shared/collabPrivacy'

interface Props {
  active: boolean
  activeView: string
  sharedWorkspace: string
  roster: Array<{ id: string; name: string }>
  onReturnToShared: () => void
}

/** Shown whenever live workspace sharing is active and the user opens a private (non-shared) tab */
export default function CollabPrivateNotice({
  active,
  activeView,
  sharedWorkspace,
  roster,
  onReturnToShared
}: Props): React.JSX.Element | null {
  const [dismissedView, setDismissedView] = useState<string | null>(null)

  useEffect(() => {
    setDismissedView(null)
  }, [activeView, active])

  if (!active || isSharedCollabView(activeView) || dismissedView === activeView) return null

  const info = getPrivateCollabViewInfo(activeView)
  const audience = formatCollabAudience(roster)

  return (
    <div
      className="collab-private-notice"
      data-testid="collab-private-view-notice"
      role="status"
      aria-live="polite"
    >
      <span className="collab-private-icon" aria-hidden="true">
        <Lock size={13} />
      </span>
      <div className="collab-private-copy">
        <span className="collab-private-title">
          <strong>{info.label}</strong> isn&apos;t shared with {audience}
        </span>
        <span className="collab-private-sub">
          {info.detail} Only {sharedWorkspace ? `#${sharedWorkspace}` : 'the shared workspace'} Board, Backlog &amp; Wall are shared.
        </span>
      </div>
      <button
        type="button"
        className="collab-private-return"
        onClick={onReturnToShared}
      >
        <span>Shared board</span>
        <ArrowRight size={12} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="collab-private-close"
        aria-label="Dismiss privacy notice"
        title="Dismiss"
        onClick={() => setDismissedView(activeView)}
      >
        <X size={13} aria-hidden="true" />
      </button>
    </div>
  )
}
