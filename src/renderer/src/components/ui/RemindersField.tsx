import React, { useState } from 'react'
import { Bell, Plus, X } from 'lucide-react'

interface Props {
  reminders: number[]
  onChange: (next: number[]) => void
  disabled?: boolean
}

const PRESETS = [
  { minutes: 0, label: 'At due time' },
  { minutes: 5, label: '5 min before' },
  { minutes: 15, label: '15 min before' },
  { minutes: 30, label: '30 min before' },
  { minutes: 60, label: '1 hour before' },
  { minutes: 1440, label: '1 day before' }
]

export function formatReminderLabel(minutes: number): string {
  if (minutes === 0) return 'At due time'
  if (minutes < 60) return `${minutes}m before`
  if (minutes % 1440 === 0) {
    const d = minutes / 1440
    return `${d}d before`
  }
  if (minutes % 60 === 0) {
    const h = minutes / 60
    return `${h}h before`
  }
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m before`
}

export function parseRemindersFromMeta(metadataRaw: string | undefined): number[] {
  if (!metadataRaw) return []
  try {
    const meta = JSON.parse(metadataRaw) as { reminders?: unknown; reminderMinutes?: unknown }
    const out = new Set<number>()
    if (Array.isArray(meta.reminders)) {
      for (const v of meta.reminders) {
        const n = Math.floor(Number(v))
        if (Number.isFinite(n) && n >= 0 && n <= 10_080) out.add(n)
      }
    }
    if (typeof meta.reminderMinutes === 'number' && Number.isFinite(meta.reminderMinutes) && meta.reminderMinutes >= 0) {
      out.add(Math.min(Math.floor(meta.reminderMinutes), 10_080))
    }
    return [...out].sort((a, b) => a - b)
  } catch {
    return []
  }
}

export default function RemindersField({ reminders, onChange, disabled = false }: Props): React.JSX.Element {
  const [customMinutes, setCustomMinutes] = useState('')

  const add = (mins: number) => {
    if (!Number.isFinite(mins) || mins < 0) return
    const clamped = Math.min(Math.floor(mins), 10_080)
    if (reminders.includes(clamped)) return
    onChange([...reminders, clamped].sort((a, b) => a - b))
  }

  const remove = (mins: number) => {
    onChange(reminders.filter(m => m !== mins))
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      {reminders.length > 0 && (
        <div className="row-4px" style={{ flexWrap: 'wrap', gap: '6px' }}>
          {reminders.map(m => (
            <span
              key={m}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '3px 9px',
                borderRadius: 'var(--radius-full)',
                background: 'var(--color-surface-1)',
                border: '1px solid var(--color-surface-offset)',
                fontSize: 'var(--text-xs)',
                color: 'var(--color-text-base)'
              }}
            >
              <Bell size={11} aria-hidden="true" style={{ color: 'var(--color-text-muted)' }} />
              {formatReminderLabel(m)}
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Remove ${formatReminderLabel(m)}`}
                  onClick={() => remove(m)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--color-text-muted)',
                    cursor: 'pointer',
                    padding: 0,
                    display: 'inline-flex'
                  }}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {!disabled && (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
          <select
            aria-label="Add reminder preset"
            className="input-md"
            style={{
              width: 'auto',
              height: '32px',
              padding: '4px 10px',
              fontSize: 'var(--text-xs)',
              lineHeight: 1.3
            }}
            value=""
            onChange={e => {
              if (e.target.value === '') return
              add(Number(e.target.value))
            }}
          >
            <option value="">+ Add reminder…</option>
            {PRESETS.filter(p => !reminders.includes(p.minutes)).map(p => (
              <option key={p.minutes} value={p.minutes}>{p.label}</option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            max={10080}
            placeholder="Custom (min)"
            aria-label="Custom reminder minutes before"
            className="input-md no-spinner"
            style={{
              width: '124px',
              height: '32px',
              padding: '4px 10px',
              fontSize: 'var(--text-xs)',
              boxSizing: 'border-box'
            }}
            value={customMinutes}
            onChange={e => setCustomMinutes(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && customMinutes.trim()) {
                e.preventDefault()
                add(Number(customMinutes))
                setCustomMinutes('')
              }
            }}
          />
          <button
            type="button"
            className="btn-secondary"
            style={{
              height: '32px',
              padding: '0 10px',
              fontSize: 'var(--text-xs)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              boxSizing: 'border-box'
            }}
            disabled={!customMinutes.trim()}
            onClick={() => {
              if (!customMinutes.trim()) return
              add(Number(customMinutes))
              setCustomMinutes('')
            }}
          >
            <Plus size={12} aria-hidden="true" />
            <span>Add</span>
          </button>
        </div>
      )}
    </div>
  )
}
