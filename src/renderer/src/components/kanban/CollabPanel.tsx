import { useEffect, useRef, useState } from 'react'
import { useAppStore } from '../../store/appStore'
import { useToast } from '../ui/Toast'
import { authorLabel, DISPLAY_NAME_MAX } from '@shared/identity'
import { CODE_EXAMPLE, parseInternetCode } from '@shared/internetPairing'
import { peerPresenceColor } from '../../../../shared/collabProtocol'
import HeaderBtn from './HeaderBtn'
import type { CollabSession } from './useCollabSession'

export default function CollabPanel({ session }: { session: CollabSession }) {
  const setWorkspace = useAppStore(s => s.setWorkspace)
  const setView = useAppStore(s => s.setView)
  const setSettingsTab = useAppStore(s => s.setSettingsTab)
  const { toast } = useToast()
  const joinable = parseInternetCode(session.joinCode) !== null

  const collabPopoverRef = useRef<HTMLDivElement>(null)
  const { setPopoverOpen } = session

  const [followingPeerId, setFollowingPeerId] = useState<string | null>(null)
  const [followingPeerName, setFollowingPeerName] = useState<string | null>(null)
  const [copiedCode, setCopiedCode] = useState(false)
  const [peerLocations, setPeerLocations] = useState<Record<string, string>>({})

  useEffect(() => {
    const handleFollowingChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ followingPeerId: string | null; name?: string | null }>).detail
      setFollowingPeerId(detail ? detail.followingPeerId : null)
      setFollowingPeerName(detail?.name ?? null)
    }
    const handlePeerView = (e: Event) => {
      const detail = (e as CustomEvent<{ peerId?: string; view?: string; activity?: string }>).detail
      const peerId = detail?.peerId
      if (!peerId || !detail.view) return
      const text = detail.activity ? `${detail.view} · ${detail.activity}` : detail.view
      setPeerLocations(prev => ({ ...prev, [peerId]: text }))
    }
    window.addEventListener('collab-following-changed', handleFollowingChanged)
    window.addEventListener('collab-peer-view', handlePeerView)
    return () => {
      window.removeEventListener('collab-following-changed', handleFollowingChanged)
      window.removeEventListener('collab-peer-view', handlePeerView)
    }
  }, [])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (collabPopoverRef.current && !collabPopoverRef.current.contains(e.target as Node)) {
        setPopoverOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && session.popoverOpen) setPopoverOpen(false)
    }
    document.addEventListener('mousedown', handler)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', handler)
      document.removeEventListener('keydown', onKey)
    }
  }, [setPopoverOpen, session.popoverOpen])

  return (
    <div className="relative" ref={collabPopoverRef}>
      <HeaderBtn
        onClick={() => session.setPopoverOpen(v => !v)}
        title="Share this board with someone else"
        icon={
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: session.active ? 'var(--color-secondary)' : 'inherit' }}>
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/>
            <circle cx="9" cy="7" r="4"/>
            <path d="M22 21v-2a4 4 0 0 0-3-3.87"/>
            <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
          </svg>
        }
        active={session.popoverOpen}
      >
        {session.active ? (session.isHost ? 'Hosting Live' : 'Joined Live') : 'Share'}
        {session.active && (
          <span style={{
            display: 'inline-block',
            width: '6px',
            height: '6px',
            borderRadius: '50%',
            background: 'var(--color-secondary)',
            marginLeft: '4px'
          }} />
        )}
      </HeaderBtn>

      {session.popoverOpen && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            zIndex: 100,
            background: 'var(--color-surface-elevated)',
            border: '1px solid var(--color-surface-offset)',
            borderRadius: 'var(--radius-lg)',
            boxShadow: 'var(--shadow-xl)',
            width: '308px',
            maxHeight: 'calc(100vh - 72px)',
            overflowY: 'auto',
            padding: 'var(--space-4)',
            display: 'flex',
            flexDirection: 'column',
            gap: 'var(--space-3)',
            animation: 'dropdown-in 150ms var(--ease-enter)'
          }}
        >
          <div className="section-head-between">
            <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--weight-semibold)', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Share This Board
            </span>
            {session.active && (
              <span style={{
                fontSize: 'var(--text-2xs)',
                background: session.elsewhere ? 'var(--color-warning-muted)' : 'var(--color-secondary-muted)',
                color: session.elsewhere ? 'var(--color-warning)' : 'var(--color-secondary)',
                padding: '2px 6px',
                borderRadius: 'var(--radius-full)',
                fontWeight: 'var(--weight-semibold)'
              }}>
                {session.elsewhere ? 'Elsewhere' : 'Active'}
              </span>
            )}
          </div>

          {/* the session stays in its workspace; showing Active here read like a dead connection */}
          {session.elsewhere && (
            <div style={{
              fontSize: 'var(--text-xs)',
              color: 'var(--color-warning)',
              background: 'var(--color-warning-muted)',
              border: '1px solid var(--color-warning)',
              borderRadius: 'var(--radius-md)',
              padding: 'var(--space-2) var(--space-3)',
              lineHeight: 1.4
            }}>
              You are sharing <strong>#{session.workspace}</strong>, not the board you are looking
              at. Nothing here is being shared.
              <button
                onClick={() => {
                  setWorkspace(session.workspace)
                  session.setPopoverOpen(false)
                }}
                style={{
                  display: 'block',
                  marginTop: '6px',
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  font: 'inherit',
                  color: 'var(--color-warning)',
                  cursor: 'pointer',
                  textDecoration: 'underline'
                }}
              >
                Go back to #{session.workspace}
              </button>
            </div>
          )}

          {!session.active ? (
            <div className="col-md">
              {/* one name for hosting and joining, card history credits it */}
              <div className="col">
                <span className="text-label-xs-medium">Your Name</span>
                <p className="text-caption-flush">
                  Shown against your changes on a shared board.
                  {session.osUserName && ` Left empty, changes are credited to ${session.osUserName}.`}
                </p>
                <input
                  value={session.displayName}
                  maxLength={DISPLAY_NAME_MAX}
                  onChange={e => session.setDisplayName(e.target.value)}
                  onBlur={session.saveDisplayName}
                  // the real fallback, not an invented example
                  placeholder={session.osUserName || 'e.g. Dimitris'}
                  style={{
                    marginTop: '2px',
                    background: 'var(--color-surface-2)',
                    border: '1px solid var(--color-surface-offset)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--color-text-base)',
                    fontSize: 'var(--text-xs)',
                    padding: '6px var(--space-2)'
                  }}
                />
              </div>

              <div className="col">
                <span className="text-label-xs-medium">Invite Someone</span>
                <p className="text-caption-flush">Give another person this workspace&apos;s Board, Backlog &amp; Wall to read or edit live.</p>
                <p className="collab-panel-privacy-note">
                  Calendar, Clipboard, Notes, Logs, Focus, Renewals, Analytics, Cheatsheets &amp; Settings are never shared.
                </p>
                
                <div className="flex-gap-mt2">
                  <button
                    onClick={() => {
                      session.host('collaborative')
                    }}
                    className="collab-panel-host-collab"
                    style={{
                      flex: 1,
                      fontSize: 'var(--text-xs)',
                      fontWeight: 'var(--weight-semibold)',
                      border: '1px solid var(--color-secondary)',
                      padding: '6px 0',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      transition: 'all 0.2s'
                    }}
                  >
                    Collaborative
                  </button>
                  <button
                    onClick={() => {
                      session.host('readonly')
                    }}
                    className="collab-panel-secondary"
                    style={{
                      flex: 1,
                      fontSize: 'var(--text-xs)',
                      fontWeight: 'var(--weight-semibold)',
                      padding: '6px 0',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      transition: 'all 0.2s'
                    }}
                  >
                    Read-Only
                  </button>
                </div>
              </div>

              <div style={{ height: '1px', background: 'var(--color-surface-offset)' }} />

              <div className="col">
                <span className="text-label-xs-medium">Join Someone's Board</span>
                <div className="flex-4px">
                  <input
                    type="text"
                    maxLength={13}
                    placeholder={`Code, e.g. ${CODE_EXAMPLE}`}
                    aria-label="Code from the person sharing"
                    spellCheck={false}
                    autoComplete="off"
                    value={session.joinCode}
                    onChange={e => session.setJoinCode(e.target.value.toUpperCase())}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && joinable) session.join(session.joinCode)
                    }}
                    style={{
                      flex: 1,
                      background: 'var(--color-surface-2)',
                      border: '1px solid var(--color-surface-offset)',
                      borderRadius: 'var(--radius-md)',
                      padding: '5px 8px',
                      fontSize: 'var(--text-xs)',
                      fontFamily: 'monospace',
                      letterSpacing: '0.04em',
                      color: 'var(--color-text-base)'
                    }}
                  />
                  <button
                    onClick={() => {
                      session.join(session.joinCode)
                    }}
                    disabled={!joinable}
                    style={{
                      fontSize: 'var(--text-xs)',
                      fontWeight: 'var(--weight-semibold)',
                      background: !joinable ? 'var(--color-surface-offset)' : 'var(--color-secondary)',
                      color: !joinable ? 'var(--color-text-muted)' : 'var(--color-text-inverted)',
                      border: 'none',
                      padding: '0 var(--space-3)',
                      borderRadius: 'var(--radius-md)',
                      cursor: !joinable ? 'not-allowed' : 'pointer'
                    }}
                  >
                    Join
                  </button>
                </div>
              </div>

              {/* the two features are one word apart, each says what it isn't */}
              <p style={{
                fontSize: 'var(--text-xs)',
                color: 'var(--color-text-faint)',
                margin: 0,
                paddingTop: 'var(--space-2)',
                borderTop: '1px solid var(--color-surface-offset)',
                lineHeight: 1.4
              }}>
                This is for another person, and covers this board only. To keep your own
                machines in step, use{' '}
                <button
                  onClick={() => {
                    session.setPopoverOpen(false)
                    setView('settings')
                    setSettingsTab('sync')
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    font: 'inherit',
                    color: 'var(--color-secondary)',
                    cursor: 'pointer',
                    textDecoration: 'underline'
                  }}
                >
                  Device Sync
                </button>.
              </p>
            </div>
          ) : (
            <div className="col-md">
              <div style={{ background: 'var(--color-surface-offset)', padding: 'var(--space-3)', borderRadius: 'var(--radius-md)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                <div className="row-between">
                  <span className="text-caption">Role:</span>
                  <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--weight-semibold)', color: 'var(--color-text-base)' }}>
                    {session.isHost ? `Host (${session.mode === 'readonly' ? 'Read-Only' : 'Collaborative'})` : 'Client'}
                  </span>
                </div>
                
                {session.code && (
                  <div className="row-between">
                    <span className="text-caption">Passcode:</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(session.code)
                        setCopiedCode(true)
                        setTimeout(() => setCopiedCode(false), 1500)
                        toast('Passcode copied to clipboard')
                      }}
                      style={{
                        fontSize: 'var(--text-xs)',
                        fontFamily: 'monospace',
                        letterSpacing: '0.06em',
                        fontWeight: 'var(--weight-bold)',
                        color: 'var(--color-secondary)',
                        background: 'var(--color-surface-2)',
                        border: '1px solid var(--color-surface-offset)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '2px 7px',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px'
                      }}
                      title="Click to copy passcode"
                    >
                      <span>{session.code}</span>
                      {copiedCode ? (
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                      ) : (
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
                      )}
                    </button>
                  </div>
                )}

                {/* who's in the room, not just that someone is */}
                <div className="col-4px">
                  <span className="text-caption">
                    {session.isHost
                      ? `In this board (${session.roster.length})`
                      : `Also here (${session.roster.length})`}
                  </span>
                  {session.roster.length === 0 ? (
                    <span className="text-caption-faint">
                      Waiting for someone to join with the code…
                    </span>
                  ) : (
                    session.roster.map(member => {
                      const isFollowing = (followingPeerId !== null && followingPeerId === member.id) ||
                        (Boolean(followingPeerName) && Boolean(member.name) && followingPeerName?.trim().toLowerCase() === member.name.trim().toLowerCase())
                      const peerColor = peerPresenceColor(member.id)
                      const peerWhere = peerLocations[member.id]

                      return (
                        <div key={member.id} className="row-between" style={{ gap: 'var(--space-2)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
                            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: peerColor, flexShrink: 0 }} aria-hidden="true" />
                            <div style={{ minWidth: 0 }}>
                              <div style={{
                                fontSize: 'var(--text-xs)',
                                fontWeight: 'var(--weight-semibold)',
                                color: 'var(--color-text-base)',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap'
                              }}>
                                {authorLabel(member.name)}
                              </div>
                              {peerWhere && (
                                <div style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {peerWhere}
                                </div>
                              )}
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginLeft: 'auto', flexShrink: 0 }}>
                            <button
                              type="button"
                              onClick={() => {
                                window.dispatchEvent(new CustomEvent('collab-jump-to-peer', { detail: { peerId: member.id, name: member.name } }))
                                session.setPopoverOpen(false)
                              }}
                              title={`Jump to ${authorLabel(member.name)}`}
                              style={{
                                background: 'transparent',
                                border: '1px solid var(--color-surface-offset)',
                                borderRadius: 'var(--radius-sm)',
                                padding: '1px 6px',
                                fontSize: 'var(--text-2xs)',
                                color: 'var(--color-text-muted)',
                                cursor: 'pointer'
                              }}
                            >
                              Jump
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isFollowing) {
                                  window.dispatchEvent(new CustomEvent('collab-stop-following'))
                                  toast(`Stopped following ${authorLabel(member.name)}`)
                                } else {
                                  window.dispatchEvent(new CustomEvent('collab-follow-peer', { detail: { peerId: member.id, name: member.name } }))
                                  toast(`Following ${authorLabel(member.name)}`)
                                  session.setPopoverOpen(false)
                                }
                              }}
                              title={isFollowing ? `Stop following ${authorLabel(member.name)}` : `Auto-follow ${authorLabel(member.name)}`}
                              style={{
                                background: isFollowing ? 'var(--color-secondary)' : 'transparent',
                                border: isFollowing ? '1px solid var(--color-secondary)' : '1px solid var(--color-surface-offset)',
                                borderRadius: 'var(--radius-sm)',
                                padding: '1px 6px',
                                fontSize: 'var(--text-2xs)',
                                color: isFollowing ? 'var(--color-text-inverted)' : 'var(--color-text-muted)',
                                fontWeight: isFollowing ? 'var(--weight-bold)' : 'normal',
                                cursor: 'pointer',
                                transition: 'all 0.15s ease'
                              }}
                            >
                              {isFollowing ? 'Unfollow' : 'Follow'}
                            </button>
                            {/* host only, and not from a board it isn't looking at */}
                            {session.isHost && !session.elsewhere && (
                              <button
                                onClick={() => session.removeGuest(member)}
                                title={`Remove ${authorLabel(member.name)}`}
                                className="collab-panel-remove text-faint"
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  padding: '0 2px',
                                  fontSize: 'var(--text-xs)',
                                  fontWeight: 'var(--weight-semibold)',
                                  cursor: 'pointer',
                                  flexShrink: 0
                                }}
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })
                  )}
                </div>

                <div style={{ height: '1px', background: 'var(--color-surface-1)', margin: '4px 0' }} />

                <div className="col-2px">
                  <span className="text-micro-faint" style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: session.elsewhere ? 'var(--color-warning)' : 'var(--color-secondary)' }} aria-hidden="true" />
                    Connection
                  </span>
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {session.progress || (session.isHost ? 'Ready to share' : 'Connected')}
                  </span>
                </div>
              </div>

              {/* host only, while someone's in */}
              {session.isHost && (
                <div className="col">
                  <button
                    onClick={() => session.setGuestMode(session.mode === 'readonly' ? 'collaborative' : 'readonly')}
                    title={session.mode === 'readonly'
                      ? 'Let them make changes to the board'
                      : 'Let them look, but not change anything'}
                    className="border-offset hover-border-accent"
                    style={{
                      width: '100%',
                      fontSize: 'var(--text-xs)',
                      fontWeight: 'var(--weight-semibold)',
                      background: 'transparent',
                      color: 'var(--color-text-base)',
                      padding: '6px 0',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      transition: 'border-color var(--duration-fast) var(--ease-default)'
                    }}
                  >
                    {session.mode === 'readonly' ? 'Let them edit' : 'Make it read-only'}
                  </button>

                  {!session.elsewhere && (
                    <button
                      onClick={session.rotateCode}
                      title="Disconnect everyone and issue a new passcode"
                      className="collab-panel-rotate bg-clear"
                      style={{
                        width: '100%',
                        fontSize: 'var(--text-xs)',
                        fontWeight: 'var(--weight-semibold)',
                        color: 'var(--color-warning)',
                        border: '1px solid var(--color-warning)',
                        padding: '6px 0',
                        borderRadius: 'var(--radius-md)',
                        cursor: 'pointer',
                        transition: 'background var(--duration-fast) var(--ease-default)'
                      }}
                    >
                      Change passcode
                    </button>
                  )}
                </div>
              )}

              <button
                onClick={session.disconnect}
                className="collab-panel-disconnect"
                style={{
                  width: '100%',
                  fontSize: 'var(--text-xs)',
                  fontWeight: 'var(--weight-semibold)',
                  border: '1px solid var(--color-destructive)',
                  padding: '6px 0',
                  borderRadius: 'var(--radius-md)',
                  cursor: 'pointer',
                  transition: 'all 0.2s'
                }}
              >
                Disconnect Share
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
