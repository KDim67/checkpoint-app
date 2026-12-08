import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore, type ActiveView } from '../store/appStore'
import { useCollab } from '../context/CollabContext'
import { ToastContext } from '../components/ui/toastContext'
import { defaultViewEnabledMap, readViewFeatures, VIEW_FEATURES, type ViewEnabledMap } from './features'
import type { PeerViewMessage, PeerCursorMessage } from '../../../shared/collabProtocol'
import { peerPresenceColor } from '../../../shared/collabProtocol'
import { isSharedCollabView } from '../../../shared/collabPrivacy'

export interface PeerPresenceState {
  peerId: string
  view: string
  wallId?: string
  name: string
  color: string
  activity?: string
  targetId?: string
  lastSeen: number
}

export function useCollabFollow() {
  const activeView = useAppStore(s => s.activeView)
  const setView = useAppStore(s => s.setView)
  const activeWorkspace = useAppStore(s => s.activeWorkspace)
  const collab = useCollab()
  const toast = useContext(ToastContext)?.toast

  const enabledViewsRef = useRef<ViewEnabledMap>(defaultViewEnabledMap())
  const blockedToastRef = useRef<string | null>(null)

  useEffect(() => {
    let active = true
    const load = () => {
      readViewFeatures()
        .then(map => { if (active) enabledViewsRef.current = map })
        .catch(() => {})
    }
    load()
    window.addEventListener('settings-update-features', load)
    return () => {
      active = false
      window.removeEventListener('settings-update-features', load)
    }
  }, [])

  const navigateIfEnabled = useCallback((view: string, peerName?: string | null): boolean => {
    if (!isSharedCollabView(view)) return false
    const key = view as ActiveView
    if (enabledViewsRef.current[key] === false) {
      const label = VIEW_FEATURES.find(f => f.view === key)?.label || view
      const noticeKey = `${peerName || ''}:${view}`
      if (blockedToastRef.current !== noticeKey) {
        blockedToastRef.current = noticeKey
        toast?.(
          `Cannot go to ${label}${peerName ? ` (${peerName} is there)` : ''} because you have that tab disabled.`,
          { id: 'collab-follow-disabled-tab', type: 'warning', duration: 4000 }
        )
      }
      return false
    }
    blockedToastRef.current = null
    if (key !== activeView) setView(key)
    return true
  }, [activeView, setView, toast])

  const [peersMap, setPeersMap] = useState<Map<string, PeerPresenceState>>(() => new Map())
  const [followingPeerId, setFollowingPeerId] = useState<string | null>(null)
  const [followingPeerName, setFollowingPeerName] = useState<string | null>(null)

  const myName = collab.displayName || collab.osUserName || 'Anonymous'

  const myActivityRef = useRef<{ activity?: string; targetId?: string }>({})

  const broadcastMyView = useCallback(() => {
    if (!collab.active || !isSharedCollabView(activeView)) return
    window.dispatchEvent(
      new CustomEvent('collab-my-view', {
        detail: {
          view: activeView,
          name: myName,
          activity: myActivityRef.current.activity,
          targetId: myActivityRef.current.targetId
        }
      })
    )
  }, [activeView, collab.active, myName])

  // Clear item-level activity when switching views, then broadcast the new view
  useEffect(() => {
    myActivityRef.current = {}
    broadcastMyView()
  }, [broadcastMyView, activeWorkspace])

  useEffect(() => {
    const handleMyActivity = (e: Event) => {
      const detail = (e as CustomEvent<{ activity?: string; targetId?: string }>).detail
      myActivityRef.current = {
        activity: detail?.activity,
        targetId: detail?.targetId
      }
      broadcastMyView()
    }
    window.addEventListener('collab-my-activity', handleMyActivity)
    return () => window.removeEventListener('collab-my-activity', handleMyActivity)
  }, [broadcastMyView])

  // Periodic heartbeat every 4s to ensure late-joining or reconnecting peers stay in view sync
  useEffect(() => {
    if (!collab.active) return
    const timer = setInterval(() => {
      broadcastMyView()
    }, 4000)
    return () => clearInterval(timer)
  }, [broadcastMyView, collab.active])

  const findPeer = useCallback((idOrName: string, name?: string): PeerPresenceState | undefined => {
    if (peersMap.has(idOrName)) return peersMap.get(idOrName)
    for (const p of peersMap.values()) {
      if (p.peerId === idOrName) return p
      if (name && p.name.trim().toLowerCase() === name.trim().toLowerCase()) return p
      if (p.name.trim().toLowerCase() === idOrName.trim().toLowerCase()) return p
    }
    return undefined
  }, [peersMap])

  const stopFollowing = useCallback(() => {
    blockedToastRef.current = null
    setFollowingPeerId(null)
    setFollowingPeerName(null)
    window.dispatchEvent(
      new CustomEvent('collab-following-changed', {
        detail: { followingPeerId: null, name: null }
      })
    )
  }, [])

  const startFollowing = useCallback((peerId: string, name?: string) => {
    const peer = findPeer(peerId, name)
    const effectiveId = peer?.peerId || peerId
    const effectiveName = peer?.name || name || null
    setFollowingPeerId(effectiveId)
    setFollowingPeerName(effectiveName)

    window.dispatchEvent(
      new CustomEvent('collab-following-changed', {
        detail: { followingPeerId: effectiveId, name: effectiveName }
      })
    )

    // Navigate to peer's view immediately
    const targetView = peer?.view
    if (targetView) {
      navigateIfEnabled(targetView, effectiveName)
    } else if (activeView === 'kanban') {
      navigateIfEnabled('wall', effectiveName)
    }
    window.dispatchEvent(new CustomEvent('collab-request-view'))
  }, [findPeer, activeView, navigateIfEnabled])

  const jumpToPeer = useCallback((peerId: string, name?: string) => {
    const peer = findPeer(peerId, name)
    const targetView = peer?.view
    if (targetView) {
      navigateIfEnabled(targetView, peer?.name || name)
    } else if (activeView === 'kanban') {
      navigateIfEnabled('wall', peer?.name || name)
    }
    window.dispatchEvent(new CustomEvent('collab-request-view'))
  }, [findPeer, activeView, navigateIfEnabled])

  // Listen to remote view and presence updates
  useEffect(() => {
    const handlePeerView = (e: Event) => {
      const detail = (e as CustomEvent<PeerViewMessage>).detail
      if (!detail || !detail.peerId || !detail.view || !isSharedCollabView(detail.view)) return

      setPeersMap(prev => {
        const next = new Map(prev)
        next.set(detail.peerId, {
          peerId: detail.peerId,
          view: detail.view,
          wallId: detail.wallId,
          name: detail.name || 'Anonymous',
          color: detail.color || peerPresenceColor(detail.peerId),
          activity: detail.activity,
          targetId: detail.targetId,
          lastSeen: Date.now()
        })
        return next
      })

      // If currently following this peer (by ID or name), follow their view transition!
      const isTargetPeer = followingPeerId === detail.peerId ||
        (Boolean(followingPeerName) && detail.name && detail.name.trim().toLowerCase() === followingPeerName?.trim().toLowerCase())

      if (isTargetPeer) {
        if (detail.view !== activeView) {
          navigateIfEnabled(detail.view, detail.name || followingPeerName)
        } else {
          blockedToastRef.current = null
        }
      }
    }

    const handlePeerCursor = (e: Event) => {
      const detail = (e as CustomEvent<PeerCursorMessage>).detail
      if (!detail || !detail.peerId) return

      const view = detail.view || 'wall'
      setPeersMap(prev => {
        const next = new Map(prev)
        const existing = next.get(detail.peerId)
        next.set(detail.peerId, {
          peerId: detail.peerId,
          view,
          wallId: detail.wallId || existing?.wallId,
          name: detail.name || existing?.name || 'Anonymous',
          color: detail.color || existing?.color || peerPresenceColor(detail.peerId),
          lastSeen: Date.now()
        })
        return next
      })

      const isTargetPeer = followingPeerId === detail.peerId ||
        (Boolean(followingPeerName) && detail.name && detail.name.trim().toLowerCase() === followingPeerName?.trim().toLowerCase())

      if (isTargetPeer && activeView !== view) {
        navigateIfEnabled(view, detail.name || followingPeerName)
      }
    }

    const handlePeerLeft = (e: Event) => {
      const detail = (e as CustomEvent<{ peerId: string }>).detail
      if (!detail?.peerId) return

      if (detail.peerId === followingPeerId) {
        stopFollowing()
      }

      setPeersMap(prev => {
        if (!prev.has(detail.peerId)) return prev
        const next = new Map(prev)
        next.delete(detail.peerId)
        return next
      })
    }

    const handlePresenceClear = () => {
      stopFollowing()
      setPeersMap(new Map())
    }

    const handleFollowEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ peerId: string; name?: string }>).detail
      if (!detail?.peerId) return
      const isAlreadyFollowing = followingPeerId === detail.peerId ||
        (Boolean(followingPeerName) && detail.name && detail.name.trim().toLowerCase() === followingPeerName?.trim().toLowerCase())

      if (isAlreadyFollowing) {
        stopFollowing()
      } else {
        startFollowing(detail.peerId, detail.name)
      }
    }

    const handleJumpEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ peerId: string; name?: string }>).detail
      if (!detail?.peerId) return
      jumpToPeer(detail.peerId, detail.name)
    }

    const handleStopFollowEvent = () => {
      stopFollowing()
    }

    const handleRequestView = () => {
      broadcastMyView()
    }

    window.addEventListener('collab-peer-view', handlePeerView)
    window.addEventListener('collab-peer-cursor', handlePeerCursor)
    window.addEventListener('collab-peer-left', handlePeerLeft)
    window.addEventListener('collab-presence-clear', handlePresenceClear)
    window.addEventListener('collab-follow-peer', handleFollowEvent)
    window.addEventListener('collab-jump-to-peer', handleJumpEvent)
    window.addEventListener('collab-stop-follow', handleStopFollowEvent)
    window.addEventListener('collab-stop-following', handleStopFollowEvent)
    window.addEventListener('collab-request-view', handleRequestView)

    return () => {
      window.removeEventListener('collab-peer-view', handlePeerView)
      window.removeEventListener('collab-peer-cursor', handlePeerCursor)
      window.removeEventListener('collab-peer-left', handlePeerLeft)
      window.removeEventListener('collab-presence-clear', handlePresenceClear)
      window.removeEventListener('collab-follow-peer', handleFollowEvent)
      window.removeEventListener('collab-jump-to-peer', handleJumpEvent)
      window.removeEventListener('collab-stop-follow', handleStopFollowEvent)
      window.removeEventListener('collab-stop-following', handleStopFollowEvent)
      window.removeEventListener('collab-request-view', handleRequestView)
    }
  }, [followingPeerId, followingPeerName, activeView, navigateIfEnabled, startFollowing, stopFollowing, jumpToPeer, broadcastMyView])

  // Cancel follow on Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && followingPeerId) {
        stopFollowing()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [followingPeerId, stopFollowing])

  const followingPeer = useMemo(() => {
    if (!followingPeerId) return null
    const direct = peersMap.get(followingPeerId)
    if (direct) return direct
    if (followingPeerName) {
      for (const p of peersMap.values()) {
        if (p.name.trim().toLowerCase() === followingPeerName.trim().toLowerCase()) return p
      }
      return {
        peerId: followingPeerId,
        view: activeView === 'kanban' ? 'wall' : 'kanban',
        name: followingPeerName,
        color: peerPresenceColor(followingPeerId),
        lastSeen: Date.now()
      }
    }
    return null
  }, [followingPeerId, followingPeerName, peersMap, activeView])

  return {
    peersMap,
    peers: peersMap,
    followingPeerId,
    followingPeer,
    startFollowing,
    stopFollowing,
    jumpToPeer
  }
}
