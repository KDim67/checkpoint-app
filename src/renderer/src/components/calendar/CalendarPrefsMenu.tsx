import React, { useState } from 'react'
import Popover from './Popover'
import type { SpeedyMeetingsConfig, WorkingHoursSchedule } from '../../../../shared/calendar'
import type { CustomSpan } from './layout'

const TZ_CHOICES = [
  { value: '', label: 'None' },
  { value: 'UTC', label: 'UTC' },
  { value: 'America/New_York', label: 'New York (EST/EDT)' },
  { value: 'America/Los_Angeles', label: 'Los Angeles (PST/PDT)' },
  { value: 'Europe/London', label: 'London (GMT/BST)' },
  { value: 'Europe/Berlin', label: 'Berlin (CET/CEST)' },
  { value: 'Europe/Athens', label: 'Athens (EET/EEST)' },
  { value: 'Asia/Tokyo', label: 'Tokyo (JST)' }
]

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

interface Props {
  at: { x: number; y: number }
  density: 'comfortable' | 'compact'
  showCompleted: boolean
  hideWeekends: boolean
  use24h: boolean
  weekStartPref: 'auto' | 'sun' | 'mon' | 'sat'
  workStartHour: number
  workEndHour: number
  workingHours?: WorkingHoursSchedule
  secondaryTz: string
  tertiaryTz?: string
  customSpan?: CustomSpan
  speedyConfig?: SpeedyMeetingsConfig
  allWorkspaces: boolean
  onDensity: (next: 'comfortable' | 'compact') => void
  onShowCompleted: (next: boolean) => void
  onHideWeekends: (next: boolean) => void
  onUse24h: (next: boolean) => void
  onWeekStart: (next: 'auto' | 'sun' | 'mon' | 'sat') => void
  onWorkHours: (start: number, end: number) => void
  onWorkingHoursSchedule?: (next: WorkingHoursSchedule) => void
  onSecondaryTz: (tz: string) => void
  onTertiaryTz?: (tz: string) => void
  onCustomSpan?: (next: CustomSpan) => void
  onSpeedyConfig?: (next: SpeedyMeetingsConfig) => void
  onAllWorkspaces: () => void
  onClose: () => void
}

export default function CalendarPrefsMenu({
  at,
  density,
  showCompleted,
  hideWeekends,
  use24h,
  weekStartPref,
  workStartHour,
  workEndHour,
  workingHours,
  secondaryTz,
  tertiaryTz = '',
  customSpan = { unit: 'days', count: 4 },
  speedyConfig = { enabled: false, mode: 'shorten', bufferMinutes: 5 },
  allWorkspaces,
  onDensity,
  onShowCompleted,
  onHideWeekends,
  onUse24h,
  onWeekStart,
  onWorkHours,
  onWorkingHoursSchedule,
  onSecondaryTz,
  onTertiaryTz,
  onCustomSpan,
  onSpeedyConfig,
  onAllWorkspaces,
  onClose
}: Props): React.JSX.Element {
  const [editDay, setEditDay] = useState<number>(1)
  const [splitOpen, setSplitOpen] = useState(false)
  const dayShifts = workingHours?.[editDay] ?? []
  return (
    <Popover at={at} label="Calendar display options" onClose={onClose}>
      <div className="cal-prefs-menu">
        <div className="cal-popover-title">View options</div>

        <div className="cal-prefs-section">
          <label className="cal-prefs-check">
            <input type="checkbox" checked={allWorkspaces} onChange={onAllWorkspaces} />
            <span>Show all workspaces</span>
          </label>
          <label className="cal-prefs-check">
            <input type="checkbox" checked={showCompleted} onChange={e => onShowCompleted(e.target.checked)} />
            <span>Show completed tasks</span>
          </label>
          <label className="cal-prefs-check">
            <input type="checkbox" checked={hideWeekends} onChange={e => onHideWeekends(e.target.checked)} />
            <span>Hide weekends (Sat–Sun)</span>
          </label>
          <label className="cal-prefs-check">
            <input type="checkbox" checked={use24h} onChange={e => onUse24h(e.target.checked)} />
            <span>24-hour clock</span>
          </label>
        </div>

        <div className="cal-prefs-divider" />

        <div className="cal-prefs-row">
          <span className="cal-prefs-label">Density</span>
          <span className="row-4px" role="radiogroup" aria-label="Density">
            {(['comfortable', 'compact'] as const).map(d => (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={density === d}
                className="renewal-filter"
                onClick={() => onDensity(d)}
              >
                {d === 'comfortable' ? 'Comfort' : 'Compact'}
              </button>
            ))}
          </span>
        </div>

        <div className="cal-prefs-row">
          <span className="cal-prefs-label">Week starts</span>
          <span className="row-4px" role="radiogroup" aria-label="Week start">
            {([
              { id: 'auto', label: 'Auto' },
              { id: 'mon', label: 'Mon' },
              { id: 'sun', label: 'Sun' },
              { id: 'sat', label: 'Sat' }
            ] as const).map(w => (
              <button
                key={w.id}
                type="button"
                role="radio"
                aria-checked={weekStartPref === w.id}
                className="renewal-filter"
                onClick={() => onWeekStart(w.id)}
              >
                {w.label}
              </button>
            ))}
          </span>
        </div>

        <div className="cal-prefs-row">
          <span className="cal-prefs-label">Work hours</span>
          <div className="row-4px" style={{ alignItems: 'center' }}>
            <select
              aria-label="Work start hour"
              className="cal-input cal-select"
              value={workStartHour}
              onChange={e => onWorkHours(Number(e.target.value), workEndHour)}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>
              ))}
            </select>
            <span className="text-sub">–</span>
            <select
              aria-label="Work end hour"
              className="cal-input cal-select"
              value={workEndHour}
              onChange={e => onWorkHours(workStartHour, Number(e.target.value))}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="cal-prefs-row">
          <span className="cal-prefs-label">2nd timezone</span>
          <select
            aria-label="Secondary timezone"
            className="cal-input cal-select"
            value={secondaryTz}
            onChange={e => onSecondaryTz(e.target.value)}
          >
            {TZ_CHOICES.map(tz => <option key={tz.value} value={tz.value}>{tz.label}</option>)}
          </select>
        </div>

        {onTertiaryTz && (
          <div className="cal-prefs-row">
            <span className="cal-prefs-label">3rd timezone</span>
            <select
              aria-label="Tertiary timezone"
              className="cal-input cal-select"
              value={tertiaryTz}
              onChange={e => onTertiaryTz(e.target.value)}
            >
              {TZ_CHOICES.map(tz => <option key={tz.value} value={tz.value}>{tz.label}</option>)}
            </select>
          </div>
        )}

        {onCustomSpan && (
          <div className="cal-prefs-row">
            <span className="cal-prefs-label">Custom view</span>
            <div className="row-4px" style={{ alignItems: 'center' }}>
              <input
                type="number"
                aria-label="Custom span count"
                min={2}
                max={customSpan.unit === 'weeks' ? 4 : 7}
                className="cal-input cal-input-compact no-spinner"
                style={{ width: '46px' }}
                value={customSpan.count}
                onChange={e => onCustomSpan({ ...customSpan, count: Number(e.target.value) || 2 })}
              />
              <select
                aria-label="Custom span unit"
                className="cal-input cal-select cal-select-compact"
                value={customSpan.unit}
                onChange={e => {
                  const unit = e.target.value as 'days' | 'weeks'
                  onCustomSpan({ unit, count: unit === 'weeks' ? Math.min(4, Math.max(2, customSpan.count)) : Math.min(7, Math.max(2, customSpan.count)) })
                }}
              >
                <option value="days">Days (2–7)</option>
                <option value="weeks">Weeks (2–4)</option>
              </select>
            </div>
          </div>
        )}

        {onSpeedyConfig && (
          <div className="cal-prefs-section">
            <label className="cal-prefs-check">
              <input
                type="checkbox"
                checked={speedyConfig.enabled}
                onChange={e => onSpeedyConfig({ ...speedyConfig, enabled: e.target.checked })}
              />
              <span>Speedy meetings (30→25m, 60→50m)</span>
            </label>
          </div>
        )}

        {onWorkingHoursSchedule && workingHours && (
          <div className="cal-prefs-section">
            <button
              type="button"
              className="cal-toggle-chip"
              aria-expanded={splitOpen}
              onClick={() => setSplitOpen(v => !v)}
            >
              {splitOpen ? 'Hide weekday split shifts' : 'Per-weekday & split shifts…'}
            </button>
            {splitOpen && (
              <div className="cal-shifts-editor">
                <div className="row-4px" style={{ flexWrap: 'wrap' }}>
                  {WEEKDAY_LABELS.map((wd, idx) => (
                    <button
                      key={wd}
                      type="button"
                      className="renewal-filter"
                      aria-pressed={editDay === idx}
                      onClick={() => setEditDay(idx)}
                    >
                      {wd}
                    </button>
                  ))}
                </div>
                {dayShifts.map((shift, idx) => (
                  <div key={idx} className="row-4px" style={{ alignItems: 'center' }}>
                    <select
                      aria-label={`Shift ${idx + 1} start`}
                      className="cal-input cal-select cal-select-compact"
                      value={shift.startHour}
                      onChange={e => {
                        const next = { ...workingHours }
                        next[editDay] = dayShifts.map((s, i) => (i === idx ? { ...s, startHour: Number(e.target.value) } : s))
                        onWorkingHoursSchedule(next)
                      }}
                    >
                      {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>)}
                    </select>
                    <span className="text-sub">–</span>
                    <select
                      aria-label={`Shift ${idx + 1} end`}
                      className="cal-input cal-select cal-select-compact"
                      value={shift.endHour}
                      onChange={e => {
                        const next = { ...workingHours }
                        next[editDay] = dayShifts.map((s, i) => (i === idx ? { ...s, endHour: Number(e.target.value) } : s))
                        onWorkingHoursSchedule(next)
                      }}
                    >
                      {Array.from({ length: 25 }, (_, h) => <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>)}
                    </select>
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => {
                        const next = { ...workingHours }
                        next[editDay] = dayShifts.filter((_, i) => i !== idx)
                        onWorkingHoursSchedule(next)
                      }}
                    >
                      ×
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="renewal-filter"
                  onClick={() => {
                    const next = { ...workingHours }
                    const baseStart = dayShifts.length === 0 ? 9 : Math.min(22, dayShifts[dayShifts.length - 1].endHour + 1)
                    next[editDay] = [...dayShifts, { startHour: baseStart, endHour: Math.min(24, baseStart + 3) }]
                    onWorkingHoursSchedule(next)
                  }}
                >
                  + Add shift
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </Popover>
  )
}
