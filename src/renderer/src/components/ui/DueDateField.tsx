/** a due date typed the way it is said, "fri 3pm" or "20 oct", with the calendar a click away */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { dayKey, monthGrid, sameDay } from '../../../../shared/calendar'
import { parseDueText } from '../../../../shared/naturalDate'
import { dateInputValue, formatDue, fromDateInput, isAllDay, localDayOf, type CalendarDay } from '../../../../shared/dueDate'

interface Props {
  value: number | null
  onChange: (dueAt: number | null) => void
  disabled?: boolean
  /** for a label elsewhere to point at */
  id?: string
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']

function selectedDayOf(value: number | null): CalendarDay | null {
  if (value === null) return null
  const d = new Date(value)
  if (isAllDay(value)) {
    return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() }
  }
  return localDayOf(value)
}

function toYyyyMmDd(d: CalendarDay): string {
  return `${d.year}-${String(d.month + 1).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
}

export default function DueDateField({ value, onChange, disabled = false, id }: Props): React.JSX.Element {
  /** null while it shows the saved date, the words while they are being typed */
  const [draft, setDraft] = useState<string | null>(null)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [viewMonth, setViewMonth] = useState<{ year: number; month: number }>(() => {
    const base = selectedDayOf(value) ?? localDayOf(Date.now())
    return { year: base.year, month: base.month }
  })
  const [popPos, setPopPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 })

  const boxRef = useRef<HTMLDivElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const pickerRef = useRef<HTMLInputElement>(null)

  const today = localDayOf(Date.now())
  const selectedDay = useMemo(() => selectedDayOf(value), [value])
  const monthDays = useMemo(() => monthGrid(viewMonth.year, viewMonth.month, 0), [viewMonth.year, viewMonth.month])
  const monthTitle = useMemo(
    () => new Date(viewMonth.year, viewMonth.month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
    [viewMonth.year, viewMonth.month]
  )

  useLayoutEffect(() => {
    if (!calendarOpen || !boxRef.current) return
    const update = () => {
      if (!boxRef.current) return
      const rect = boxRef.current.getBoundingClientRect()
      const popW = popRef.current?.offsetWidth ?? 248
      const popH = popRef.current?.offsetHeight ?? 290
      const margin = 12
      const left = Math.max(margin, Math.min(rect.left, window.innerWidth - popW - margin))
      const fitsBelow = rect.bottom + 6 + popH <= window.innerHeight - margin
      const top = fitsBelow
        ? rect.bottom + 6
        : Math.max(margin, rect.top - popH - 6)
      setPopPos({ left, top })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [calendarOpen, viewMonth.year, viewMonth.month])

  useEffect(() => {
    if (!calendarOpen) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (boxRef.current?.contains(t) || popRef.current?.contains(t)) return
      setCalendarOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setCalendarOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [calendarOpen])

  const stepMonth = (dir: 1 | -1): void => {
    const d = new Date(viewMonth.year, viewMonth.month + dir, 1)
    setViewMonth({ year: d.getFullYear(), month: d.getMonth() })
  }

  const pickDay = (d: CalendarDay): void => {
    onChange(fromDateInput(toYyyyMmDd(d), value))
    setCalendarOpen(false)
  }

  const reading = draft === null ? undefined : parseDueText(draft)
  const shown = draft ?? (value === null ? '' : formatDue(value))

  const commit = (): void => {
    if (draft === null) return
    const next = parseDueText(draft)
    // unreadable words stay on screen with the hint, rather than quietly becoming nothing
    if (next === undefined) return
    setDraft(null)
    if (next !== value) onChange(next)
  }

  return (
    <div className="col-sm" style={{ flex: 1, minWidth: 0 }}>
      <div ref={boxRef} style={{
        position: 'relative', display: 'flex', alignItems: 'center', gap: 'var(--space-1)',
        background: 'var(--color-surface-1)',
        border: `1px solid ${reading === undefined && draft !== null && draft.trim() ? 'var(--color-error)' : 'var(--color-surface-offset)'}`,
        borderRadius: 'var(--radius-md)',
        padding: '0 var(--space-1) 0 var(--space-3)'
      }}>
        <input
          id={id}
          type="text"
          value={shown}
          disabled={disabled}
          placeholder="No due date"
          aria-label="Due date"
          aria-describedby={id ? `${id}-hint` : undefined}
          onFocus={() => setDraft(value === null ? '' : formatDue(value))}
          onChange={e => setDraft(e.target.value)}
          onBlur={() => {
            commit()
            // left unreadable: back to what is saved, the hint has had its say
            setDraft(null)
          }}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); commit(); (e.currentTarget as HTMLInputElement).blur() }
            if (e.key === 'Escape' && draft !== null) { e.stopPropagation(); setDraft(null); (e.currentTarget as HTMLInputElement).blur() }
          }}
          style={{
            flex: 1, minWidth: 0, background: 'transparent', border: 'none',
            color: 'var(--color-text-base)', fontSize: 'var(--text-sm)',
            padding: 'var(--space-2) 0', outline: 'none'
          }}
        />
        {value !== null && !disabled && (
          <button
            type="button"
            className="btn-icon"
            title="Clear the due date"
            aria-label="Clear the due date"
            onClick={() => onChange(null)}
            style={{ width: '24px', height: '24px' }}
          >
            <X size={12} />
          </button>
        )}
        <button
          type="button"
          className="btn-icon"
          title="Pick from a calendar"
          aria-label="Pick the due date from a calendar"
          aria-expanded={calendarOpen}
          disabled={disabled}
          onClick={() => {
            if (!calendarOpen) {
              const base = selectedDayOf(value) ?? localDayOf(Date.now())
              setViewMonth({ year: base.year, month: base.month })
            }
            setCalendarOpen(v => !v)
          }}
          style={{ width: '24px', height: '24px' }}
        >
          <CalendarDays size={13} />
        </button>
        {/* kept hidden for date-input parity; the calendar icon opens the themed picker below */}
        <input
          ref={pickerRef}
          type="date"
          tabIndex={-1}
          aria-hidden
          value={dateInputValue(value)}
          onChange={e => onChange(fromDateInput(e.target.value, value))}
          style={{ position: 'absolute', width: 0, height: 0, opacity: 0, pointerEvents: 'none' }}
        />
      </div>

      {calendarOpen && !disabled && (
        <div
          ref={popRef}
          className="cal-datepicker-popover cal-mini"
          role="dialog"
          aria-label="Choose due date"
          style={{ left: `${popPos.left}px`, top: `${popPos.top}px` }}
          onClick={e => e.stopPropagation()}
        >
          <div className="cal-mini-head">
            <span className="cal-mini-title">{monthTitle}</span>
            <div className="row-4px">
              <button type="button" className="btn-ghost cal-mini-nav" aria-label="Previous month" onClick={() => stepMonth(-1)}>
                <ChevronLeft size={14} aria-hidden="true" />
              </button>
              <button type="button" className="btn-ghost cal-mini-nav" aria-label="Next month" onClick={() => stepMonth(1)}>
                <ChevronRight size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="cal-mini-grid" aria-label={monthTitle}>
            {WEEKDAYS.map(w => (
              <div key={w} className="cal-mini-wd" aria-hidden="true">{w}</div>
            ))}
            {monthDays.map(d => {
              const isToday = sameDay(d, today)
              const isSelected = selectedDay ? sameDay(d, selectedDay) : false
              const outside = d.month !== viewMonth.month
              return (
                <button
                  key={dayKey(d)}
                  type="button"
                  className="cal-mini-day"
                  data-today={isToday ? 'true' : undefined}
                  data-selected={isSelected ? 'true' : undefined}
                  data-outside={outside ? 'true' : undefined}
                  onClick={() => pickDay(d)}
                >
                  {d.day}
                </button>
              )
            })}
          </div>
          <div className="cal-datepicker-foot">
            <button
              type="button"
              className="cal-datepicker-action"
              onClick={() => { onChange(null); setCalendarOpen(false) }}
            >
              Clear
            </button>
            <button
              type="button"
              className="cal-datepicker-action"
              data-primary="true"
              onClick={() => pickDay(today)}
            >
              Today
            </button>
          </div>
        </div>
      )}

      {draft !== null && (
        <span id={id ? `${id}-hint` : undefined} className="text-micro-dim" aria-live="polite">
          {!draft.trim()
            ? 'Enter clears it. Try “tomorrow”, “fri 3pm” or “20 oct”'
            : reading === undefined
              ? 'Not a date I can read. Try “tomorrow”, “fri 3pm” or “20 oct”'
              : reading === null ? 'Enter clears it' : `Due ${formatDue(reading)}`}
        </span>
      )}
    </div>
  )
}
