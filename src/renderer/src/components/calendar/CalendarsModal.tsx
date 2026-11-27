import React, { useEffect, useState } from 'react'
import { CalendarPlus, Download, RefreshCw, Upload } from 'lucide-react'
import ModalShell from '../ui/ModalShell'
import * as calendarApi from '../../data/calendar'
import { getBoolSetting, setBoolSetting } from '../../lib/settings'
import { WORKSPACE_COLORS, type WorkspaceEntry } from '../../lib/createWorkspace'
import { cssVars } from './actions'
import type { CalendarSubscription } from '../../../../shared/calendarApi'

const WIN_SYNC_SETTING = 'windows_calendar_sync'

interface Props {
  subscriptions: CalendarSubscription[]
  workspaces: WorkspaceEntry[]
  onChanged: () => void
  onClose: () => void
}

const updatedAt = (s: CalendarSubscription): string =>
  s.lastOk ? `Updated ${new Date(s.lastOk).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'Not updated yet'

/** add one by its private link, and see each calendar's state; the link itself never comes back to this screen */
export default function CalendarsModal({ subscriptions, workspaces, onChanged, onClose }: Props): React.JSX.Element {
  const [name, setName] = useState('')
  const [link, setLink] = useState('')
  const [color, setColor] = useState(WORKSPACE_COLORS[0])
  const [workspace, setWorkspace] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [winAutoSync, setWinAutoSync] = useState(false)

  useEffect(() => {
    void getBoolSetting(WIN_SYNC_SETTING, false).then(setWinAutoSync)
  }, [])

  const toggleWinAutoSync = async (next: boolean): Promise<void> => {
    setWinAutoSync(next)
    await setBoolSetting(WIN_SYNC_SETTING, next)
    if (next) {
      setBusy(true); setMessage(null)
      try {
        const res = await calendarApi.syncWindows(null)
        if (!res.ok) {
          setMessage({ kind: 'error', text: res.reason })
          return
        }
        const { imported, pushed, note } = res.value
        setMessage({ kind: 'ok', text: `Windows Calendar auto-sync enabled (${imported} read, ${pushed} pushed).${note ? ` ${note}` : ''}` })
        onChanged()
      } finally {
        setBusy(false)
      }
    } else {
      setMessage({ kind: 'ok', text: 'Windows Calendar auto-sync turned off.' })
    }
  }

  const add = async (): Promise<void> => {
    setBusy(true)
    setMessage(null)
    try {
      const result = await calendarApi.subscribe({ name, url: link, color, workspace: workspace || null })
      if (!result.ok) {
        setMessage({ kind: 'error', text: result.reason })
        return
      }
      const { subscription, events } = result.value
      setMessage({ kind: 'ok', text: `Added ${subscription.name}: ${events === 1 ? '1 event' : `${events} events`}.` })
      setName('')
      setLink('')
      onChanged()
    } finally {
      setBusy(false)
    }
  }

  const change = async (id: string, patch: { name?: string; color?: string; workspace?: string | null }): Promise<void> => {
    const result = await calendarApi.updateSubscription(id, patch)
    if (!result.ok) setMessage({ kind: 'error', text: result.reason })
    onChanged()
  }

  const remove = async (id: string): Promise<void> => {
    setConfirming(null)
    const result = await calendarApi.unsubscribe(id)
    if (!result.ok) setMessage({ kind: 'error', text: result.reason })
    onChanged()
  }

  const refreshAll = async (): Promise<void> => {
    setRefreshing(true)
    try {
      await calendarApi.refresh(true)
      onChanged()
    } finally {
      setRefreshing(false)
    }
  }

  return (
    <ModalShell label="Calendars" onClose={onClose} width="560px">
      <div className="row-between" style={{ alignItems: 'flex-start', gap: '12px' }}>
        <div>
          <div className="plugin-consent-title">Calendars</div>
          <div className="text-sub">
            Connect private iCal links, import/export .ics files, or sync with Windows Calendar. Kept local on this computer.
          </div>
        </div>
        {subscriptions.length > 0 && (
          <button type="button" className="btn-ghost" onClick={() => void refreshAll()} disabled={refreshing} aria-label="Refresh every calendar" title="Refresh all calendars">
            <RefreshCw size={14} aria-hidden="true" className={refreshing ? 'animate-spin' : undefined} />
          </button>
        )}
      </div>

      <div className="cal-win-sync-card">
        <div className="cal-win-sync-text">
          <div className="text-item">Windows Calendar auto-sync</div>
          <div className="text-sub" style={{ fontSize: 'var(--text-2xs)' }}>
            Syncs Checkpoint due items with the local Windows Calendar store (Windows 11&apos;s taskbar clock flyout does not display calendar events).
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={winAutoSync}
          aria-label="Toggle Windows Calendar auto-sync"
          className="cal-switch"
          disabled={busy}
          onClick={() => void toggleWinAutoSync(!winAutoSync)}
        >
          <span className="cal-switch-thumb" />
        </button>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
          gap: '8px',
          marginTop: '10px'
        }}
      >
        <button
          type="button"
          className="btn-secondary"
          style={{ justifyContent: 'center', whiteSpace: 'nowrap', padding: '7px 10px', fontSize: 'var(--text-xs)' }}
          onClick={() => void (async () => {
            setBusy(true); setMessage(null)
            try {
              const res = await calendarApi.syncWindows(null)
              if (!res.ok) { setMessage({ kind: 'error', text: res.reason }); return }
              const { imported, pushed, note } = res.value
              setMessage({ kind: 'ok', text: `Windows Calendar: ${imported} read, ${pushed} pushed.${note ? ` ${note}` : ''}` })
              onChanged()
            } finally { setBusy(false) }
          })()}
          disabled={busy}
        >
          <span className="row-4px"><RefreshCw size={13} aria-hidden="true" />Windows Sync</span>
        </button>
        <button
          type="button"
          className="btn-secondary"
          style={{ justifyContent: 'center', whiteSpace: 'nowrap', padding: '7px 10px', fontSize: 'var(--text-xs)' }}
          onClick={() => void (async () => {
            setBusy(true); setMessage(null)
            try {
              const res = await calendarApi.importIcs({ color, workspace: workspace || null })
              if (!res.ok) { if (res.reason !== 'Cancelled.') setMessage({ kind: 'error', text: res.reason }); return }
              setMessage({ kind: 'ok', text: `Imported ${res.value.subscription.name}: ${res.value.events} events.` })
              onChanged()
            } finally { setBusy(false) }
          })()}
          disabled={busy}
        >
          <span className="row-4px"><Upload size={13} aria-hidden="true" />Import .ics</span>
        </button>
        <button
          type="button"
          className="btn-secondary"
          style={{ justifyContent: 'center', whiteSpace: 'nowrap', padding: '7px 10px', fontSize: 'var(--text-xs)' }}
          onClick={() => void (async () => {
            setBusy(true); setMessage(null)
            try {
              const res = await calendarApi.exportIcs(null)
              if (!res.ok) { if (res.reason !== 'Cancelled.') setMessage({ kind: 'error', text: res.reason }); return }
              setMessage({ kind: 'ok', text: `Exported ${res.value.count} items to .ics.` })
            } finally { setBusy(false) }
          })()}
          disabled={busy}
        >
          <span className="row-4px"><Download size={13} aria-hidden="true" />Export .ics</span>
        </button>
      </div>

      {subscriptions.length > 0 && (
        <ul className="cal-subscriptions">
          {subscriptions.map(s => (
            <li key={s.id} className="cal-subscription">
              <span className="cal-swatch" style={cssVars({ '--cal-chip-color': s.color })} aria-hidden="true" />
              <div className="fill">
                <input
                  className="cal-input cal-inline-input"
                  defaultValue={s.name}
                  aria-label={`Name of ${s.name}`}
                  onBlur={e => { if (e.target.value.trim() && e.target.value.trim() !== s.name) void change(s.id, { name: e.target.value }) }}
                />
                <div className="cal-subscription-meta">
                  <span>{s.host}</span>
                  {s.error ? <span className="cal-subscription-error">{s.error}</span> : <span>{updatedAt(s)}</span>}
                </div>
              </div>
              <select
                className="cal-input cal-select"
                aria-label={`Workspace for ${s.name}`}
                value={s.workspace ?? ''}
                onChange={e => void change(s.id, { workspace: e.target.value || null })}
              >
                <option value="">Every workspace</option>
                {workspaces.map(w => <option key={w.slug} value={w.slug}>{w.name}</option>)}
              </select>
              {confirming === s.id ? (
                <button type="button" className="btn-secondary cal-danger" onClick={() => void remove(s.id)}>Remove it</button>
              ) : (
                <button type="button" className="btn-ghost" onClick={() => setConfirming(s.id)}>Remove</button>
              )}
            </li>
          ))}
        </ul>
      )}

      <form className="cal-subscribe" style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--color-surface-offset)' }} onSubmit={e => { e.preventDefault(); void add() }}>
        <div className="text-item">Subscribe via iCal link</div>
        <input className="cal-input" placeholder="Name, for example Personal" aria-label="Name" value={name} onChange={e => setName(e.target.value)} />
        <input
          className="cal-input"
          placeholder="Private iCal link, https:// or webcal://"
          aria-label="Private iCal link"
          autoComplete="off"
          spellCheck={false}
          value={link}
          onChange={e => setLink(e.target.value)}
        />
        <div className="cal-quick-row">
          <span className="row-4px" role="radiogroup" aria-label="Colour">
            {WORKSPACE_COLORS.map(c => (
              <button key={c} type="button" role="radio" aria-checked={color === c} aria-label={`Colour ${c}`}
                className="cal-swatch cal-swatch-pick" style={cssVars({ '--cal-chip-color': c })} onClick={() => setColor(c)} />
            ))}
          </span>
          <select className="cal-input cal-select" aria-label="Workspace" value={workspace} onChange={e => setWorkspace(e.target.value)}>
            <option value="">Every workspace</option>
            {workspaces.map(w => <option key={w.slug} value={w.slug}>{w.name}</option>)}
          </select>
        </div>
        <div className="text-sub">
          In Google Calendar it is under the calendar's Settings, as "Secret address in iCal format". Anyone with the link can read
          the calendar, so Checkpoint keeps it encrypted and never shows it again.
        </div>
        {message && <div className={message.kind === 'error' ? 'plugin-setting-error' : 'cal-ok'} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</div>}
        <div className="cal-popover-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Done</button>
          <button type="submit" className="btn-primary" disabled={busy || !name.trim() || !link.trim()}>
            <span className="row-4px"><CalendarPlus size={14} aria-hidden="true" />{busy ? 'Checking…' : 'Add calendar'}</span>
          </button>
        </div>
      </form>
    </ModalShell>
  )
}
