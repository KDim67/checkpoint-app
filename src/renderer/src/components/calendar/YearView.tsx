import React, { useMemo } from 'react'
import { useCalendarActions } from './actions'
import { weekdayNames, yearMonths, type DayContents } from './layout'
import { dayKey, sameDay } from '../../../../shared/calendar'
import type { CalendarDay } from '../../../../shared/dueDate'

interface Props {
  year: number
  today: CalendarDay
  weekStart: number
  contents: Map<string, DayContents>
  onSelectDay: (day: CalendarDay) => void
}

/** 12-month Year overview showing activity dots, today highlight, and click-to-zoom into a day */
export default function YearView({ year, today, weekStart, contents, onSelectDay }: Props): React.JSX.Element {
  const actions = useCalendarActions()
  const months = useMemo(() => yearMonths(year, weekStart), [year, weekStart])
  const weekdays = useMemo(() => weekdayNames(weekStart).map(w => w.slice(0, 2)), [weekStart])

  return (
    <div className="cal-year-grid" role="region" aria-label={`Year ${year}`}>
      {months.map(m => {
        const isCurrentMonth = year === today.year && m.month === today.month
        return (
        <section
          key={m.month}
          className="cal-year-month"
          data-current-month={isCurrentMonth ? 'true' : undefined}
          aria-label={m.name}
        >
          <div className="cal-year-month-title">{m.name}</div>
          <div className="cal-year-weekdays">
            {weekdays.map((w, i) => (
              <span key={i}>{w}</span>
            ))}
          </div>
          <div className="cal-year-days">
            {m.days.map(d => {
              const outside = d.month !== m.month
              const key = dayKey(d)
              const cell = contents.get(key)
              const count = (cell?.entries.length ?? 0) + (cell?.counts.log?.length ?? 0) + (cell?.counts.commits?.length ?? 0)
              const isToday = !outside && sameDay(d, today)
              const dotColors = (cell?.entries ?? []).slice(0, 3).map(e => actions.colorOf(e))
              return (
                <button
                  key={`${m.month}:${key}`}
                  type="button"
                  className="cal-year-day"
                  data-outside={outside ? 'true' : undefined}
                  data-today={isToday ? 'true' : undefined}
                  data-busy={count > 0 && !outside ? 'true' : undefined}
                  title={count > 0 ? `${m.name} ${d.day}: ${count} item${count === 1 ? '' : 's'}` : `${m.name} ${d.day}`}
                  onClick={() => onSelectDay(d)}
                  onContextMenu={e => {
                    e.preventDefault()
                    actions.showDay(d, e.currentTarget)
                  }}
                >
                  <span>{d.day}</span>
                  {!outside && dotColors.length > 0 && (
                    <span className="cal-year-dots" aria-hidden="true">
                      {dotColors.map((c, idx) => (
                        <span key={idx} className="cal-year-dot" style={{ background: c }} />
                      ))}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </section>
        )
      })}
    </div>
  )
}
