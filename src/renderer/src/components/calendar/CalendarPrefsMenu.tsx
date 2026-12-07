import React, { useEffect, useRef, useState } from 'react'
import { ChevronDown, Clock, Plus, X } from 'lucide-react'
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

function PrefSwitch({
  checked,
  label,
  hint,
  onChange
}: {
  checked: boolean
  label: string
  hint?: string
  onChange: (next: boolean) => void
}): React.JSX.Element {
  return (
    <label className="cal-prefs-switch-row">
      <span className="cal-prefs-switch-text">
        <span className="cal-prefs-switch-label">{label}</span>
        {hint && <span className="cal-prefs-switch-hint">{hint}</span>}
      </span>
      <span className="cal-prefs-switch" data-checked={checked ? 'true' : undefined}>
        <input
          type="checkbox"
          className="cal-prefs-switch-input"
          checked={checked}
          onChange={e => onChange(e.target.checked)}
        />
        <span className="cal-prefs-switch-track" aria-hidden="true">
          <span className="cal-prefs-switch-thumb" />
        </span>
      </span>
    </label>
  )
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
  const shiftsRef = useRef<HTMLDivElement>(null)
  const dayShifts = workingHours?.[editDay] ?? []

  useEffect(() => {
    if (splitOpen) shiftsRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
  }, [splitOpen])

  return (
    <Popover at={at} label="Calendar display options" className="cal-prefs-popover" onClose={onClose}>
      <div className="cal-prefs-menu">
        <div className="cal-prefs-head">
          <span className="cal-popover-title">View options</span>
          <button
            type="button"
            className="cal-loc-close-btn"
            aria-label="Close view options"
            title="Close (Esc)"
            onClick={onClose}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        <div className="cal-prefs-section">
          <span className="cal-prefs-kicker">Display</span>
          <PrefSwitch checked={allWorkspaces} label="Show all workspaces" onChange={() => onAllWorkspaces()} />
          <PrefSwitch checked={showCompleted} label="Show completed tasks" onChange={onShowCompleted} />
          <PrefSwitch checked={hideWeekends} label="Hide weekends" hint="Sat–Sun" onChange={onHideWeekends} />
          <PrefSwitch checked={use24h} label="24-hour clock" onChange={onUse24h} />
        </div>

        <div className="cal-prefs-divider" />

        <div className="cal-prefs-section">
          <span className="cal-prefs-kicker">Layout &amp; Schedule</span>
          <div className="cal-prefs-row">
            <span className="cal-prefs-label">Density</span>
            <div className="cal-prefs-seg" role="radiogroup" aria-label="Density">
              {(['comfortable', 'compact'] as const).map(d => (
                <button
                  key={d}
                  type="button"
                  role="radio"
                  aria-checked={density === d}
                  className="cal-prefs-seg-btn"
                  onClick={() => onDensity(d)}
                >
                  {d === 'comfortable' ? 'Comfort' : 'Compact'}
                </button>
              ))}
            </div>
          </div>

          <div className="cal-prefs-row">
            <span className="cal-prefs-label">Week starts</span>
            <div className="cal-prefs-seg" role="radiogroup" aria-label="Week start">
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
                  className="cal-prefs-seg-btn"
                  onClick={() => onWeekStart(w.id)}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          <div className="cal-prefs-row">
            <span className="cal-prefs-label">Work hours</span>
            <div className="cal-prefs-control-pair">
              <select
                aria-label="Work start hour"
                className="cal-input cal-prefs-select"
                value={workStartHour}
                onChange={e => onWorkHours(Number(e.target.value), workEndHour)}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>
                ))}
              </select>
              <span className="cal-prefs-sep" aria-hidden="true">–</span>
              <select
                aria-label="Work end hour"
                className="cal-input cal-prefs-select"
                value={workEndHour}
                onChange={e => onWorkHours(workStartHour, Number(e.target.value))}
              >
                {Array.from({ length: 24 }, (_, h) => (
                  <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>
                ))}
              </select>
            </div>
          </div>

          {onCustomSpan && (
            <div className="cal-prefs-row">
              <span className="cal-prefs-label">Custom view</span>
              <div className="cal-prefs-control-pair">
                <input
                  type="number"
                  aria-label="Custom span count"
                  min={2}
                  max={customSpan.unit === 'weeks' ? 4 : 7}
                  className="cal-input cal-prefs-num no-spinner"
                  value={customSpan.count}
                  onChange={e => onCustomSpan({ ...customSpan, count: Number(e.target.value) || 2 })}
                />
                <select
                  aria-label="Custom span unit"
                  className="cal-input cal-prefs-select cal-prefs-select--grow"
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
        </div>

        <div className="cal-prefs-divider" />

        <div className="cal-prefs-section">
          <span className="cal-prefs-kicker">Timezones &amp; Meetings</span>
          <div className="cal-prefs-row">
            <span className="cal-prefs-label">2nd timezone</span>
            <select
              aria-label="Secondary timezone"
              className="cal-input cal-prefs-select cal-prefs-select--full"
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
                className="cal-input cal-prefs-select cal-prefs-select--full"
                value={tertiaryTz}
                onChange={e => onTertiaryTz(e.target.value)}
              >
                {TZ_CHOICES.map(tz => <option key={tz.value} value={tz.value}>{tz.label}</option>)}
              </select>
            </div>
          )}

          {onSpeedyConfig && (
            <PrefSwitch
              checked={speedyConfig.enabled}
              label="Speedy meetings"
              hint="30→25m, 60→50m"
              onChange={enabled => onSpeedyConfig({ ...speedyConfig, enabled })}
            />
          )}
        </div>

        {onWorkingHoursSchedule && workingHours && (
          <div className="cal-prefs-section">
            <button
              type="button"
              className="cal-prefs-disclosure"
              aria-expanded={splitOpen}
              onClick={() => setSplitOpen(v => !v)}
            >
              <span className="cal-prefs-disclosure-left">
                <Clock size={13} aria-hidden="true" />
                <span>{splitOpen ? 'Hide weekday split shifts' : 'Per-weekday & split shifts'}</span>
              </span>
              <ChevronDown size={14} aria-hidden="true" className="cal-prefs-chevron" data-open={splitOpen ? 'true' : undefined} />
            </button>
            {splitOpen && (
              <div ref={shiftsRef} className="cal-shifts-editor">
                <div className="cal-prefs-seg cal-prefs-seg--days">
                  {WEEKDAY_LABELS.map((wd, idx) => (
                    <button
                      key={wd}
                      type="button"
                      className="cal-prefs-seg-btn"
                      aria-pressed={editDay === idx}
                      onClick={() => setEditDay(idx)}
                    >
                      {wd}
                    </button>
                  ))}
                </div>
                {dayShifts.map((shift, idx) => (
                  <div key={idx} className="cal-prefs-shift-row">
                    <select
                      aria-label={`Shift ${idx + 1} start`}
                      className="cal-input cal-prefs-select"
                      value={shift.startHour}
                      onChange={e => {
                        const next = { ...workingHours }
                        next[editDay] = dayShifts.map((s, i) => (i === idx ? { ...s, startHour: Number(e.target.value) } : s))
                        onWorkingHoursSchedule(next)
                      }}
                    >
                      {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${String(h).padStart(2, '0')}:00`}</option>)}
                    </select>
                    <span className="cal-prefs-sep" aria-hidden="true">–</span>
                    <select
                      aria-label={`Shift ${idx + 1} end`}
                      className="cal-input cal-prefs-select"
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
                      className="cal-loc-close-btn"
                      aria-label={`Remove shift ${idx + 1}`}
                      onClick={() => {
                        const next = { ...workingHours }
                        next[editDay] = dayShifts.filter((_, i) => i !== idx)
                        onWorkingHoursSchedule(next)
                      }}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <button
                  type="button"
                  className="cal-prefs-add-shift"
                  onClick={() => {
                    const next = { ...workingHours }
                    const lastEnd = dayShifts.length > 0 ? dayShifts[dayShifts.length - 1].endHour : 9
                    const start = Math.min(22, lastEnd + 1)
                    next[editDay] = [...dayShifts, { startHour: start, endHour: Math.min(24, start + 3) }]
                    onWorkingHoursSchedule(next)
                  }}
                >
                  <Plus size={12} aria-hidden="true" />
                  <span>Add shift</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </Popover>
  )
}
