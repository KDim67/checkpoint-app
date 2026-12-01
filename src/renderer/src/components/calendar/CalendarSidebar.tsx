import React, { useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Clock, GripVertical, Plus, Tag, Trash2 } from 'lucide-react'
import {
  addDays,
  dayKey,
  monthGrid,
  sameDay,
  CALENDAR_LAYERS,
  type CalendarCollection,
  type CalendarLayer,
  type ColorLabel
} from '../../../../shared/calendar'
import { localDayOf, type CalendarDay } from '../../../../shared/dueDate'
import type { Item } from '../../../../shared/types'
import { WORKSPACE_COLORS } from '../../lib/createWorkspace'
import { DRAG_TYPE } from './actions'

interface Props {
  anchor: CalendarDay
  today: CalendarDay
  weekStart: number
  layers: Set<CalendarLayer>
  calendars: CalendarCollection[]
  colorLabels: ColorLabel[]
  trashedCount: number
  quickFilter: 'all' | 'tasks' | 'events' | 'focus'
  allWorkspaces: boolean
  unscheduled: Item[]
  onSelectDay: (day: CalendarDay) => void
  onToggleLayer: (layer: CalendarLayer) => void
  onToggleCalendar: (calendarId: string) => void
  onAddCalendar: (name: string, color: string) => void
  onAddColorLabel: (name: string, color: string) => void
  onSelectColorLabelFilter?: (labelId: string) => void
  onOpenTrash: () => void
  onQuickFilter: (f: 'all' | 'tasks' | 'events' | 'focus') => void
  onToggleAllWorkspaces: () => void
  onScheduleTask: (item: Item, day: CalendarDay) => void
}

const WEEKDAY_SHORT = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

function InlineColorForm({
  placeholder,
  submitLabel,
  defaultColor,
  onSave
}: {
  placeholder: string
  submitLabel: string
  defaultColor: string
  onSave: (name: string, color: string) => void
}): React.JSX.Element {
  const [name, setName] = useState('')
  const [color, setColor] = useState(defaultColor)
  return (
    <form
      className="cal-side-inline-form"
      onSubmit={e => {
        e.preventDefault()
        const trimmed = name.trim()
        if (!trimmed) return
        onSave(trimmed, color)
      }}
    >
      <input
        className="cal-input cal-input-compact"
        placeholder={placeholder}
        value={name}
        onChange={e => setName(e.target.value)}
      />
      <div className="row-4px" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <div className="row-4px">
          {WORKSPACE_COLORS.slice(0, 6).map(c => (
            <button
              key={c}
              type="button"
              aria-label={`Color ${c}`}
              className="cal-swatch cal-swatch-pick"
              aria-pressed={color === c}
              style={{ '--cal-chip-color': c } as React.CSSProperties}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
        <button type="submit" className="renewal-filter">{submitLabel}</button>
      </div>
    </form>
  )
}

export default function CalendarSidebar({
  anchor,
  today,
  weekStart,
  layers,
  calendars,
  colorLabels,
  trashedCount,
  quickFilter,
  allWorkspaces,
  unscheduled,
  onSelectDay,
  onToggleLayer,
  onToggleCalendar,
  onAddCalendar,
  onAddColorLabel,
  onSelectColorLabelFilter,
  onOpenTrash,
  onQuickFilter,
  onToggleAllWorkspaces,
  onScheduleTask
}: Props): React.JSX.Element {
  const [miniMonth, setMiniMonth] = useState<{ year: number; month: number }>(() => ({
    year: anchor.year,
    month: anchor.month
  }))
  const [addingCal, setAddingCal] = useState(false)
  const [addingLabel, setAddingLabel] = useState(false)

  const miniDays = useMemo(
    () => monthGrid(miniMonth.year, miniMonth.month, weekStart),
    [miniMonth.year, miniMonth.month, weekStart]
  )

  const monthTitle = useMemo(
    () => new Date(miniMonth.year, miniMonth.month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    [miniMonth.year, miniMonth.month]
  )

  const stepMini = (dir: 1 | -1) => {
    const d = new Date(miniMonth.year, miniMonth.month + dir, 1)
    setMiniMonth({ year: d.getFullYear(), month: d.getMonth() })
  }

  const weekdayHeaders = useMemo(
    () => Array.from({ length: 7 }, (_, i) => WEEKDAY_SHORT[(weekStart + i) % 7]),
    [weekStart]
  )

  return (
    <aside className="cal-sidebar" aria-label="Calendar navigation and layers">
      <section className="cal-mini">
        <div className="cal-mini-head">
          <span className="cal-mini-title">{monthTitle}</span>
          <div className="row-4px">
            <button type="button" className="btn-ghost cal-mini-nav" aria-label="Previous month" onClick={() => stepMini(-1)}>
              <ChevronLeft size={14} aria-hidden="true" />
            </button>
            <button type="button" className="btn-ghost cal-mini-nav" aria-label="Next month" onClick={() => stepMini(1)}>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="cal-mini-grid" aria-label={monthTitle}>
          {weekdayHeaders.map((w, i) => (
            <div key={i} className="cal-mini-wd" aria-hidden="true">{w}</div>
          ))}
          {miniDays.map(d => {
            const isToday = sameDay(d, today)
            const isAnchor = sameDay(d, anchor)
            const outside = d.month !== miniMonth.month
            return (
              <button
                key={dayKey(d)}
                type="button"
                className="cal-mini-day"
                data-today={isToday ? 'true' : undefined}
                data-selected={isAnchor ? 'true' : undefined}
                data-outside={outside ? 'true' : undefined}
                onClick={() => onSelectDay(d)}
              >
                {d.day}
              </button>
            )
          })}
        </div>
      </section>

      <section className="cal-side-section">
        <div className="cal-side-heading">Quick filter</div>
        <div className="row-4px" role="radiogroup" aria-label="Quick filter" style={{ flexWrap: 'wrap' }}>
          {([
            { id: 'all', label: 'All' },
            { id: 'tasks', label: 'Tasks' },
            { id: 'events', label: 'Events' },
            { id: 'focus', label: 'Focus' }
          ] as const).map(f => (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={quickFilter === f.id}
              className="renewal-filter"
              onClick={() => onQuickFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </section>

      <section className="cal-side-section">
        <div className="cal-side-heading">
          <span>Calendars</span>
          <button
            type="button"
            className="btn-ghost"
            aria-label="Add calendar"
            title="New calendar"
            style={{ padding: '1px 4px', fontSize: 'var(--text-2xs)' }}
            onClick={() => setAddingCal(v => !v)}
          >
            <Plus size={12} aria-hidden="true" />
          </button>
        </div>
        {addingCal && (
          <InlineColorForm
            placeholder="Calendar name…"
            submitLabel="Save"
            defaultColor={WORKSPACE_COLORS[0]}
            onSave={(name, color) => {
              onAddCalendar(name, color)
              setAddingCal(false)
            }}
          />
        )}
        <ul className="cal-side-layers">
          {calendars.map(cal => (
            <li key={cal.id}>
              <label className="cal-side-layer">
                <input
                  type="checkbox"
                  checked={cal.visible}
                  onChange={() => onToggleCalendar(cal.id)}
                />
                <span className="cal-swatch" style={{ '--cal-chip-color': cal.color, background: cal.color } as React.CSSProperties} aria-hidden="true" />
                <span className="cal-side-layer-label">{cal.name}</span>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section className="cal-side-section">
        <div className="cal-side-heading">
          <span>Color labels</span>
          <button
            type="button"
            className="btn-ghost"
            aria-label="Add color label"
            title="New color label"
            style={{ padding: '1px 4px', fontSize: 'var(--text-2xs)' }}
            onClick={() => setAddingLabel(v => !v)}
          >
            <Plus size={12} aria-hidden="true" />
          </button>
        </div>
        {addingLabel && (
          <InlineColorForm
            placeholder="Label name…"
            submitLabel="Add"
            defaultColor={WORKSPACE_COLORS[4] ?? '#8b5cf6'}
            onSave={(name, color) => {
              onAddColorLabel(name, color)
              setAddingLabel(false)
            }}
          />
        )}
        <div className="row-4px" style={{ flexWrap: 'wrap' }}>
          {colorLabels.map(lbl => (
            <button
              key={lbl.id}
              type="button"
              className="cal-label-pill"
              title={`Filter by ${lbl.name}`}
              onClick={() => onSelectColorLabelFilter?.(lbl.id)}
            >
              <Tag size={10} style={{ color: lbl.color }} aria-hidden="true" />
              <span>{lbl.name}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="cal-side-section">
        <div className="cal-side-heading">
          <span>Layers</span>
          <button
            type="button"
            className="renewal-filter"
            aria-pressed={allWorkspaces}
            onClick={onToggleAllWorkspaces}
          >
            All workspaces
          </button>
        </div>
        <ul className="cal-side-layers">
          {CALENDAR_LAYERS.map(layer => {
            const checked = layers.has(layer.id)
            return (
              <li key={layer.id}>
                <label className="cal-side-layer">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleLayer(layer.id)}
                  />
                  <span className="cal-swatch" data-layer={layer.id} aria-hidden="true" />
                  <span className="cal-side-layer-label">{layer.label}</span>
                </label>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="cal-side-section cal-side-unscheduled">
        <div className="cal-side-heading">
          <span>Unscheduled &amp; Overdue</span>
          <span className="cal-side-count">{unscheduled.length}</span>
        </div>
        {unscheduled.length === 0 ? (
          <div className="text-sub" style={{ fontSize: 'var(--text-xs)' }}>
            All tasks are scheduled.
          </div>
        ) : (
          <ul className="cal-unscheduled-list">
            {unscheduled.slice(0, 14).map(item => {
              const isLate = item.due_at !== null && item.due_at < Date.now()
              return (
                <li key={item.id} className="cal-unscheduled-item">
                  <button
                    type="button"
                    className="cal-unscheduled-btn"
                    draggable
                    title="Click to schedule today, or drag onto a day/hour"
                    onDragStart={e => {
                      e.dataTransfer.setData('application/x-checkpoint-unscheduled-item', item.id)
                      e.dataTransfer.setData(DRAG_TYPE, `item:${item.id}`)
                      e.dataTransfer.effectAllowed = 'move'
                    }}
                    onClick={() => onScheduleTask(item, localDayOf(Date.now()))}
                  >
                    <GripVertical size={12} aria-hidden="true" className="cal-unscheduled-grip" />
                    <span className="cal-unscheduled-title">{item.title || 'Untitled'}</span>
                    {isLate ? (
                      <span style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-error)', fontWeight: 600 }}>Late</span>
                    ) : (
                      <Clock size={11} aria-hidden="true" className="cal-unscheduled-clock" />
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="cal-side-section" style={{ marginTop: 'auto', paddingTop: '8px', borderTop: '1px solid var(--color-surface-offset)' }}>
        <button type="button" className="btn-ghost cal-trash-trigger" onClick={onOpenTrash}>
          <Trash2 size={13} aria-hidden="true" />
          <span>Trash</span>
          <span className="cal-side-count" style={{ marginLeft: 'auto' }}>{trashedCount}</span>
        </button>
      </section>
    </aside>
  )
}

export { addDays }
