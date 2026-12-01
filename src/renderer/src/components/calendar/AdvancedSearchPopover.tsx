import React from 'react'
import Popover from './Popover'
import {
  EMPTY_SEARCH_FILTER,
  type CalendarCollection,
  type CalendarSearchFilter,
  type ColorLabel
} from '../../../../shared/calendar'
import type { CalendarSubscription } from '../../../../shared/calendarApi'

interface Props {
  at: { x: number; y: number }
  filter: CalendarSearchFilter
  calendars: CalendarCollection[]
  subscriptions: CalendarSubscription[]
  labels: ColorLabel[]
  matchCount: number
  onChange: (next: CalendarSearchFilter) => void
  onClose: () => void
}

/** Advanced search filters for keyword, calendar, color label, participant, location, and date range */
export default function AdvancedSearchPopover({
  at,
  filter,
  calendars,
  subscriptions,
  labels,
  matchCount,
  onChange,
  onClose
}: Props): React.JSX.Element {
  const set = <K extends keyof CalendarSearchFilter>(key: K, val: CalendarSearchFilter[K]) =>
    onChange({ ...filter, [key]: val })

  return (
    <Popover at={at} label="Advanced calendar search" onClose={onClose}>
      <div className="cal-adv-search">
        <div className="cal-popover-title">
          Advanced Search <span className="text-sub" style={{ fontWeight: 400 }}>({matchCount} matches)</span>
        </div>

        <label className="cal-adv-field">
          <span>Keyword</span>
          <input
            className="cal-input cal-input-compact"
            placeholder="Title, notes, guest…"
            value={filter.query}
            onChange={e => set('query', e.target.value)}
          />
        </label>

        <div className="cal-quick-split">
          <label className="cal-adv-field">
            <span>Calendar</span>
            <select
              aria-label="Filter calendar source"
              className="cal-input cal-select cal-select-compact"
              value={filter.calendarId}
              onChange={e => set('calendarId', e.target.value)}
            >
              <option value="">All calendars</option>
              {calendars.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
              {subscriptions.map(s => (
                <option key={s.id} value={`sub:${s.id}`}>{s.name} (subscribed)</option>
              ))}
            </select>
          </label>

          <label className="cal-adv-field">
            <span>Color label</span>
            <select
              aria-label="Filter color label"
              className="cal-input cal-select cal-select-compact"
              value={filter.colorLabelId}
              onChange={e => set('colorLabelId', e.target.value)}
            >
              <option value="">Any label</option>
              {labels.map(l => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="cal-quick-split">
          <label className="cal-adv-field">
            <span>Participant</span>
            <input
              className="cal-input cal-input-compact"
              placeholder="Guest name or email"
              value={filter.participant}
              onChange={e => set('participant', e.target.value)}
            />
          </label>

          <label className="cal-adv-field">
            <span>Location / Link</span>
            <input
              className="cal-input cal-input-compact"
              placeholder="Room, Office, Meet…"
              value={filter.location}
              onChange={e => set('location', e.target.value)}
            />
          </label>
        </div>

        <div className="cal-quick-split">
          <label className="cal-adv-field">
            <span>From date</span>
            <input
              type="date"
              className="cal-input cal-input-compact cal-datetime-input"
              value={filter.fromDate}
              onChange={e => set('fromDate', e.target.value)}
            />
          </label>

          <label className="cal-adv-field">
            <span>To date</span>
            <input
              type="date"
              className="cal-input cal-input-compact cal-datetime-input"
              value={filter.toDate}
              onChange={e => set('toDate', e.target.value)}
            />
          </label>
        </div>

        <div className="cal-popover-actions">
          <button type="button" className="btn-ghost" onClick={() => onChange({ ...EMPTY_SEARCH_FILTER })}>
            Reset filters
          </button>
          <button type="button" className="btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </Popover>
  )
}
