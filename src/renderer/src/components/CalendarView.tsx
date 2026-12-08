/** everything in the app that has a date, on one calendar you can plan on */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarCheck, CalendarDays, Check, ChevronLeft, ChevronRight, Keyboard, PanelLeft, Plus, Search, SlidersHorizontal, Trash2, X } from 'lucide-react'
import MonthView from './calendar/MonthView'
import WeekView from './calendar/WeekView'
import AgendaView from './calendar/AgendaView'
import YearView from './calendar/YearView'
import Popover from './calendar/Popover'
import QuickAdd, { type QuickAddSubmit } from './calendar/QuickAdd'
import ShowMenu from './calendar/ShowMenu'
import CalendarSidebar from './calendar/CalendarSidebar'
import CalendarPrefsMenu from './calendar/CalendarPrefsMenu'
import CalendarsModal from './calendar/CalendarsModal'
import TrashModal from './calendar/TrashModal'
import AdvancedSearchPopover from './calendar/AdvancedSearchPopover'
import { seedDemoWeekIfNeeded } from './calendar/seedDemo'
import CardDetailModal from './kanban/CardDetailModal'
import TaskDetailDrawer from './backlog/TaskDetailDrawer'
import { DEFAULT_COLUMNS } from '../../../shared/boardModel'
import { DayList, EntryContextMenu, EntryDetails, type EntryDetailsPatch } from './calendar/EntryDetails'
import { CalendarActionsContext, DRAG_TYPE, isEntryDrag, type CalendarActions } from './calendar/actions'
import { byDay, clampCustomSpan, rangeOf, step, titleOf, visibleDays, type CalendarViewKind, type CustomSpan } from './calendar/layout'
import { useToast } from './ui/Toast'
import { useAppStore } from '../store/appStore'
import { getBoolSetting, getEnumSetting, getJsonSetting, setBoolSetting, setJsonSetting, setStringSetting } from '../lib/settings'
import { CALENDAR_NUDGE_SETTLE_MS } from '../lib/timings'
import * as calendarApi from '../data/calendar'
import * as itemsApi from '../data/items'
import * as recurrenceApi from '../data/recurrence'
import {
  CALENDAR_LAYERS,
  DEFAULT_COLOR_LABELS,
  DEFAULT_LOCAL_CALENDARS,
  EMPTY_SEARCH_FILTER,
  applyAutoDeclineConflicts,
  dayKey,
  defaultWorkingHours,
  dueForDrop,
  dueForNew,
  entryDay,
  firstDayOfWeek,
  matchesCalendarSearch,
  nudgedDue,
  sameDay,
  type CalendarAnswer,
  type CalendarCollection,
  type CalendarEntry,
  type CalendarLayer,
  type CalendarSearchFilter,
  type ColorLabel,
  type DropTarget,
  type Nudge,
  type SpeedyMeetingsConfig,
  type TrashedCalendarEntry,
  type WorkingHoursSchedule,
  type WorkingLocationEntry
} from '../../../shared/calendar'
import { DAY_MS, allDay, isAllDay, localDayOf, type CalendarDay } from '../../../shared/dueDate'
import type { CalendarSubscription } from '../../../shared/calendarApi'
import Presence from './ui/Presence'

// remembered per computer: none of these are in the synced list
const VIEW_SETTING = 'calendar_view'
const LAYERS_SETTING = 'calendar_layers'
const ALL_SETTING = 'calendar_all_workspaces'
const DENSITY_SETTING = 'calendar_density'
const COMPLETED_SETTING = 'calendar_show_completed'
const WEEK_START_SETTING = 'calendar_week_start'
const HIDE_WEEKENDS_SETTING = 'calendar_hide_weekends'
const USE_24H_SETTING = 'calendar_use_24h'
const SIDEBAR_OPEN_SETTING = 'calendar_sidebar_open'
const WORK_START_SETTING = 'calendar_work_start'
const WORK_END_SETTING = 'calendar_work_end'
const SECONDARY_TZ_SETTING = 'calendar_secondary_tz'
const TERTIARY_TZ_SETTING = 'calendar_tertiary_tz'
const CUSTOM_SPAN_SETTING = 'calendar_custom_span'
const CALENDARS_SETTING = 'calendar_collections'
const COLOR_LABELS_SETTING = 'calendar_color_labels'
const TRASH_SETTING = 'calendar_trash'
const WORKING_HOURS_SETTING = 'calendar_working_hours'
const WORKING_LOCATIONS_SETTING = 'calendar_working_locations'
const SPEEDY_SETTING = 'calendar_speedy_meetings'
// a calendar older than this is fetched again when the tab opens
const STALE_ON_OPEN_MS = 15 * 60_000
const MINUTE = 60_000
// a moved chip gets focus back once it is drawn in its new place, unless that takes this long
const REFOCUS_MS = 5000

const VIEWS: { id: CalendarViewKind; label: string; key: string }[] = [
  { id: 'day', label: 'Day', key: 'D' },
  { id: 'week', label: 'Week', key: 'W' },
  { id: 'month', label: 'Month', key: 'M' },
  { id: 'year', label: 'Year', key: 'Y' },
  { id: 'custom', label: 'Custom', key: 'U' },
  { id: 'agenda', label: 'Agenda', key: 'A' }
]

const DEFAULT_LAYERS = CALENDAR_LAYERS.filter(l => l.defaultOn).map(l => l.id)

type Open =
  | { kind: 'quick'; target: DropTarget; at: { x: number; y: number }; initialTime?: string; initialDuration?: number; expandMore?: boolean }
  | { kind: 'details'; entry: CalendarEntry; at: { x: number; y: number } }
  | { kind: 'menu'; entry: CalendarEntry; at: { x: number; y: number } }
  | { kind: 'day'; day: CalendarDay; at: { x: number; y: number } }
  | { kind: 'show'; at: { x: number; y: number } }
  | { kind: 'prefs'; at: { x: number; y: number } }
  | { kind: 'advSearch'; at: { x: number; y: number } }
  | { kind: 'shortcuts'; at: { x: number; y: number } }

const below = (el: HTMLElement): { x: number; y: number } => {
  const r = el.getBoundingClientRect()
  return { x: r.left, y: r.bottom + 4 }
}

/** typing, or a field that wants its own keys, keeps the calendar's letters out of the way */
const typing = (target: EventTarget | null): boolean => {
  const el = target as HTMLElement | null
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))
}

/** a due date in words: its own date for a whole day, the local date and time (or range) for a moment */
function dueText(due: number, durationMinutes?: number): string {
  if (isAllDay(due)) return new Date(due).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
  const startDate = new Date(due)
  const dayStr = startDate.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
  const startStr = startDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (durationMinutes && durationMinutes > 0) {
    const endStr = new Date(due + durationMinutes * MINUTE).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    return `${dayStr}, ${startStr} – ${endStr}`
  }
  return `${dayStr}, ${startStr}`
}

const whenText = (target: DropTarget, durationMinutes?: number): string => dueText(dueForNew(target), durationMinutes)

export default function CalendarView(): React.JSX.Element {
  const { toast } = useToast()
  const activeWorkspace = useAppStore(s => s.activeWorkspace)
  const workspaceList = useAppStore(s => s.workspaceList)
  const setView = useAppStore(s => s.setView)
  const setWorkspace = useAppStore(s => s.setWorkspace)
  const selectItem = useAppStore(s => s.selectItem)
  const setRightPanelContent = useAppStore(s => s.setRightPanelContent)
  const setPendingRenewalId = useAppStore(s => s.setPendingRenewalId)
  const setPendingRecurring = useAppStore(s => s.setPendingRecurring)

  const [ready, setReady] = useState(false)
  const [view, setCalendarView] = useState<CalendarViewKind>('month')
  const [layers, setLayers] = useState<Set<CalendarLayer>>(new Set(DEFAULT_LAYERS))
  const [allWorkspaces, setAllWorkspaces] = useState(false)
  const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable')
  const [showCompleted, setShowCompleted] = useState(true)
  const [weekStartPref, setWeekStartPref] = useState<'auto' | 'sun' | 'mon' | 'sat'>('auto')
  const [hideWeekends, setHideWeekends] = useState(false)
  const [use24h, setUse24h] = useState(false)
  const [workStartHour, setWorkStartHour] = useState(9)
  const [workEndHour, setWorkEndHour] = useState(17)
  const [workingHours, setWorkingHours] = useState<WorkingHoursSchedule>(() => defaultWorkingHours(9, 17))
  const [workingLocations, setWorkingLocations] = useState<Record<string, WorkingLocationEntry>>({})
  const [secondaryTz, setSecondaryTz] = useState('')
  const [tertiaryTz, setTertiaryTz] = useState('')
  const [customSpan, setCustomSpan] = useState<CustomSpan>({ unit: 'days', count: 4 })
  const [speedyConfig, setSpeedyConfig] = useState<SpeedyMeetingsConfig>({ enabled: false, mode: 'shorten', bufferMinutes: 5 })
  const [calendars, setCalendars] = useState<CalendarCollection[]>(DEFAULT_LOCAL_CALENDARS)
  const [colorLabels, setColorLabels] = useState<ColorLabel[]>(DEFAULT_COLOR_LABELS)
  const [trashedItems, setTrashedItems] = useState<TrashedCalendarEntry[]>([])
  const [trashOpen, setTrashOpen] = useState(false)
  const [selectedEntry, setSelectedEntry] = useState<CalendarEntry | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [unscheduled, setUnscheduled] = useState<import('../../../shared/types').Item[]>([])
  const [advSearch, setAdvSearch] = useState<CalendarSearchFilter>(EMPTY_SEARCH_FILTER)
  const [quickFilter, setQuickFilter] = useState<'all' | 'tasks' | 'events' | 'focus'>('all')
  const [now, setNow] = useState(() => Date.now())
  const today = useMemo(() => localDayOf(now), [now])
  const [anchor, setAnchor] = useState<CalendarDay>(() => localDayOf(Date.now()))
  const [answer, setAnswer] = useState<CalendarAnswer>({ entries: [], problems: [] })
  const [subscriptions, setSubscriptions] = useState<CalendarSubscription[]>([])
  const [open, setOpen] = useState<Open | null>(null)
  const [activeDrawer, setActiveDrawer] = useState<{ kind: 'card' | 'task'; id: string; item?: import('../../../shared/types').Item } | null>(null)
  const [managing, setManaging] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const request = useRef(0)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const seedAttemptedRef = useRef(false)
  // the entry as it was when the key presses began, and where they have taken it so far
  const nudging = useRef<{ entry: CalendarEntry; due: number; timer: ReturnType<typeof setTimeout> } | null>(null)
  const settleRef = useRef<() => void>(() => {})
  const refocus = useRef<{ id: string; until: number } | null>(null)

  const weekStart = useMemo(
    () => (weekStartPref === 'sun' ? 0 : weekStartPref === 'mon' ? 1 : weekStartPref === 'sat' ? 6 : firstDayOfWeek(navigator.language)),
    [weekStartPref]
  )
  const days = useMemo(() => visibleDays(view, anchor, weekStart, customSpan), [view, anchor, weekStart, customSpan])
  const range = useMemo(() => rangeOf(days), [days])
  const visibleCalendarSet = useMemo(() => {
    const map = new Map<string, CalendarCollection>()
    for (const c of calendars) map.set(c.id, c)
    return map
  }, [calendars])
  const filteredEntries = useMemo(() => {
    return answer.entries.filter(e => {
      if (!showCompleted && e.state === 'done') return false
      if (e.calendarId) {
        const cal = visibleCalendarSet.get(e.calendarId)
        if (cal && !cal.visible) return false
      }
      if (quickFilter === 'tasks' && e.layer !== 'due' && e.layer !== 'repeats') return false
      if (quickFilter === 'events' && e.layer !== 'events' && e.eventKind !== 'event') return false
      if (quickFilter === 'focus' && e.layer !== 'focus' && e.eventKind !== 'focus') return false
      return matchesCalendarSearch(e, advSearch)
    })
  }, [answer.entries, showCompleted, visibleCalendarSet, quickFilter, advSearch])
  const contents = useMemo(() => byDay(filteredEntries, days, today), [filteredEntries, days, today])

  useEffect(() => {
    void (async () => {
      const [
        savedView,
        savedLayers,
        savedAll,
        savedDensity,
        savedCompleted,
        savedWeekStart,
        savedWeekends,
        saved24h,
        savedSidebar,
        savedWorkStart,
        savedWorkEnd,
        savedTz,
        savedTz3,
        savedCustomSpan,
        savedCalendars,
        savedLabels,
        savedTrash,
        savedWorkingHours,
        savedWorkingLocations,
        savedSpeedy
      ] = await Promise.all([
        getEnumSetting(VIEW_SETTING, ['month', 'week', 'day', 'agenda', 'year', 'custom'] as const, 'month'),
        getJsonSetting<CalendarLayer[] | null>(LAYERS_SETTING, null),
        getBoolSetting(ALL_SETTING, false),
        getEnumSetting(DENSITY_SETTING, ['comfortable', 'compact'] as const, 'comfortable'),
        getBoolSetting(COMPLETED_SETTING, true),
        getEnumSetting(WEEK_START_SETTING, ['auto', 'sun', 'mon', 'sat'] as const, 'auto'),
        getBoolSetting(HIDE_WEEKENDS_SETTING, false),
        getBoolSetting(USE_24H_SETTING, false),
        getBoolSetting(SIDEBAR_OPEN_SETTING, true),
        getJsonSetting<number>(WORK_START_SETTING, 9),
        getJsonSetting<number>(WORK_END_SETTING, 17),
        getJsonSetting<string>(SECONDARY_TZ_SETTING, ''),
        getJsonSetting<string>(TERTIARY_TZ_SETTING, ''),
        getJsonSetting<CustomSpan>(CUSTOM_SPAN_SETTING, { unit: 'days', count: 4 }),
        getJsonSetting<CalendarCollection[] | null>(CALENDARS_SETTING, null),
        getJsonSetting<ColorLabel[] | null>(COLOR_LABELS_SETTING, null),
        getJsonSetting<TrashedCalendarEntry[] | null>(TRASH_SETTING, null),
        getJsonSetting<WorkingHoursSchedule | null>(WORKING_HOURS_SETTING, null),
        getJsonSetting<Record<string, WorkingLocationEntry> | null>(WORKING_LOCATIONS_SETTING, null),
        getJsonSetting<SpeedyMeetingsConfig | null>(SPEEDY_SETTING, null)
      ])
      setCalendarView(savedView)
      if (Array.isArray(savedLayers)) setLayers(new Set(savedLayers.filter(l => CALENDAR_LAYERS.some(c => c.id === l))))
      setAllWorkspaces(savedAll)
      setDensity(savedDensity)
      setShowCompleted(savedCompleted)
      setWeekStartPref(savedWeekStart)
      setHideWeekends(savedWeekends)
      setUse24h(saved24h)
      setSidebarOpen(savedSidebar)
      const ws = Number(savedWorkStart) || 9
      const we = Number(savedWorkEnd) || 17
      setWorkStartHour(ws)
      setWorkEndHour(we)
      setWorkingHours(savedWorkingHours ?? defaultWorkingHours(ws, we))
      if (savedWorkingLocations) setWorkingLocations(savedWorkingLocations)
      setSecondaryTz(savedTz || '')
      setTertiaryTz(savedTz3 || '')
      setCustomSpan(clampCustomSpan(savedCustomSpan))
      if (Array.isArray(savedCalendars) && savedCalendars.length > 0) setCalendars(savedCalendars)
      if (Array.isArray(savedLabels) && savedLabels.length > 0) setColorLabels(savedLabels)
      if (Array.isArray(savedTrash)) setTrashedItems(savedTrash)
      if (savedSpeedy) setSpeedyConfig(savedSpeedy)
      setReady(true)
    })()
  }, [])

  const personalWorkspaces = useMemo(() => workspaceList.filter(w => !w.shared), [workspaceList])
  const sharedWorkspaceSlugs = useMemo(() => new Set(workspaceList.filter(w => w.shared).map(w => w.slug)), [workspaceList])
  const defaultCalendarWorkspace = useMemo(
    () => (sharedWorkspaceSlugs.has(activeWorkspace) ? (personalWorkspaces[0]?.slug ?? activeWorkspace) : activeWorkspace),
    [activeWorkspace, personalWorkspaces, sharedWorkspaceSlugs]
  )

  const load = useCallback(async () => {
    if (!ready) return
    const id = ++request.current
    // Calendar is personal-only: exclude shared workspaces so collaborator boards never bleed into your schedule
    const queryWorkspaces = allWorkspaces
      ? (sharedWorkspaceSlugs.size > 0 ? personalWorkspaces.map(w => w.slug) : null)
      : (sharedWorkspaceSlugs.has(activeWorkspace) ? [] : [activeWorkspace])
    const [result, activeTasks, activeCards] = await Promise.all([
      calendarApi.entries({ ...range, workspaces: queryWorkspaces, layers: [...layers] }),
      sharedWorkspaceSlugs.has(activeWorkspace) ? Promise.resolve([]) : itemsApi.readItems(activeWorkspace, 'task').catch(() => []),
      sharedWorkspaceSlugs.has(activeWorkspace) ? Promise.resolve([]) : itemsApi.readItems(activeWorkspace, 'card').catch(() => [])
    ])
    // a slower answer for a page already left behind is dropped
    if (id !== request.current) return
    setUnscheduled(activeTasks.filter(t => (t.due_at === null || t.due_at < Date.now()) && t.status !== 'done' && t.status !== 'archived'))
    if (result.ok) {
      let extraItems: import('../../../shared/types').Item[] = []
      if (allWorkspaces) {
        const entryWorkspaces = result.value.entries
          .map(e => e.workspace)
          .filter((w): w is string => typeof w === 'string' && w.length > 0 && w !== activeWorkspace && !sharedWorkspaceSlugs.has(w))
        const otherWorkspaces = [...new Set([...personalWorkspaces.map(w => w.slug), ...entryWorkspaces])]
          .filter(w => w !== activeWorkspace && !sharedWorkspaceSlugs.has(w))
        if (otherWorkspaces.length > 0) {
          const batch = await Promise.all(
            otherWorkspaces.flatMap(w => [
              itemsApi.readItems(w, 'task').catch(() => []),
              itemsApi.readItems(w, 'card').catch(() => [])
            ])
          )
          if (id !== request.current) return
          extraItems = batch.flat()
        }
      }
      const byId = new Map([...activeTasks, ...activeCards, ...extraItems].map(i => [i.id, i]))
      const enriched = result.value.entries.map(e => {
        if (e.ref.kind !== 'item') return e
        const it = byId.get(e.ref.id)
        if (!it) return e
        let next = e
        if (next.color === null || next.coverMode === undefined || (next.end === null && !next.allDay)) {
          try {
            const meta = JSON.parse(it.metadata || '{}') as { cover?: { type?: unknown; value?: unknown; size?: unknown }; calendarColor?: unknown; coverColor?: unknown; durationMinutes?: unknown; estimate?: unknown }
            if (next.color === null || next.coverMode === undefined) {
              if (meta.cover?.type === 'color' && typeof meta.cover.value === 'string' && meta.cover.value) {
                next = { ...next, color: meta.cover.value, coverMode: meta.cover.size === 'full' ? 'full' : 'header' }
              } else if (typeof meta.calendarColor === 'string' && meta.calendarColor) {
                next = { ...next, color: meta.calendarColor, coverMode: 'header' }
              } else if (typeof meta.coverColor === 'string' && meta.coverColor) {
                next = { ...next, color: meta.coverColor, coverMode: 'header' }
              }
            }
            if (next.end === null && !next.allDay) {
              const durMin = typeof meta.durationMinutes === 'number' && meta.durationMinutes > 0
                ? meta.durationMinutes
                : typeof meta.estimate === 'number' && meta.estimate > 0
                  ? Math.round(meta.estimate * 60)
                  : null
              if (durMin) next = { ...next, end: next.start + durMin * MINUTE }
            }
          } catch {
            // ignore
          }
        }
        if (it.priority > 0 && next.priority === undefined) next = { ...next, priority: it.priority }
        if (it.tags && it.tags.length > 0 && !next.tags) next = { ...next, tags: it.tags }
        return next
      })
      setAnswer({ ...result.value, entries: applyAutoDeclineConflicts(enriched) })
      if (!seedAttemptedRef.current && !sharedWorkspaceSlugs.has(activeWorkspace) && typeof window !== 'undefined' && Boolean((window as unknown as { electronAPI?: unknown }).electronAPI)) {
        seedAttemptedRef.current = true
        const hasDue = [...activeTasks, ...activeCards].some(i => i.due_at !== null && i.status !== 'archived')
        void seedDemoWeekIfNeeded(activeWorkspace, hasDue).then(did => {
          if (did) void load()
        })
      }
    } else {
      setAnswer({ entries: [], problems: [{ layer: 'due', message: result.reason }] })
    }
  }, [ready, range, allWorkspaces, activeWorkspace, layers, personalWorkspaces, sharedWorkspaceSlugs])

  const loadSubscriptions = useCallback(async () => {
    const result = await calendarApi.subscriptions()
    if (result.ok) setSubscriptions(result.value)
  }, [])

  useEffect(() => { void load() }, [load])

  // anything changed elsewhere, by hand, by an agent or by sync, shows here too
  useEffect(() => {
    const again = (): void => { void load() }
    window.addEventListener('kanban-refresh', again)
    window.addEventListener('item-updated', again)
    const off = calendarApi.onChanged(() => {
      void load()
      void loadSubscriptions()
    })
    return () => {
      window.removeEventListener('kanban-refresh', again)
      window.removeEventListener('item-updated', again)
      off()
    }
  }, [load, loadSubscriptions])

  useEffect(() => {
    void (async () => {
      await loadSubscriptions()
      const fresh = await calendarApi.refresh(false, STALE_ON_OPEN_MS)
      if (fresh.ok && fresh.value) void loadSubscriptions()
    })()
  }, [loadSubscriptions])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE)
    return () => clearInterval(timer)
  }, [])

  const changeView = useCallback((next: CalendarViewKind) => {
    setCalendarView(next)
    // the agenda reads from today; month and week keep the day you were on
    if (next === 'agenda') setAnchor(localDayOf(Date.now()))
    void setStringSetting(VIEW_SETTING, next)
  }, [])

  const toggleLayer = (layer: CalendarLayer): void => {
    setLayers(current => {
      const next = new Set(current)
      if (next.has(layer)) next.delete(layer)
      else next.add(layer)
      void setJsonSetting(LAYERS_SETTING, [...next])
      return next
    })
  }

  const toggleAll = (): void => {
    setAllWorkspaces(v => {
      void setBoolSetting(ALL_SETTING, !v)
      return !v
    })
  }

  const goToday = useCallback(() => setAnchor(localDayOf(Date.now())), [])
  const page = useCallback((direction: 1 | -1) => setAnchor(a => step(view, a, direction, customSpan)), [view, customSpan])

  const deleteCalendarItemRef = useRef<(entry: CalendarEntry) => Promise<void>>(async () => {})
  const deleteCalendarItemsRef = useRef<(entries: CalendarEntry[], label?: string) => Promise<void>>(async () => {})

  const selectedEntries = useMemo(
    () => answer.entries.filter(e => e.ref.kind === 'item' && selectedIds.has(e.id)),
    [answer.entries, selectedIds]
  )

  const toggleSelect = useCallback((entry: CalendarEntry) => {
    if (entry.ref.kind !== 'item') return
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(entry.id)) next.delete(entry.id)
      else next.add(entry.id)
      return next
    })
  }, [])

  const clearSelection = useCallback(() => {
    setSelectedIds(prev => (prev.size > 0 ? new Set() : prev))
  }, [])

  const activeFilterCount = useMemo(() => {
    let count = 0
    if (advSearch.query.trim()) count++
    if (advSearch.calendarId) count++
    if (advSearch.colorLabelId) count++
    if (advSearch.participant.trim()) count++
    if (advSearch.location.trim()) count++
    if (advSearch.fromDate) count++
    if (advSearch.toDate) count++
    if (quickFilter !== 'all') count++
    return count
  }, [advSearch, quickFilter])

  const clearAllFilters = useCallback(() => {
    setAdvSearch(EMPTY_SEARCH_FILTER)
    setQuickFilter('all')
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (managing || trashOpen || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Escape' && e.target === searchInputRef.current) {
        e.preventDefault()
        if (advSearch.query) setAdvSearch(prev => ({ ...prev, query: '' }))
        else searchInputRef.current?.blur()
        return
      }
      if (typing(e.target)) return
      if (e.key === 'Escape' && !open) {
        if (selectedIds.size > 0) {
          e.preventDefault()
          clearSelection()
          return
        }
        if (activeFilterCount > 0) {
          e.preventDefault()
          clearAllFilters()
          return
        }
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !typing(e.target)) {
        if (!open && selectedEntries.length > 0) {
          e.preventDefault()
          void deleteCalendarItemsRef.current(selectedEntries)
          return
        }
        const activeEntryId = (e.target as HTMLElement | null)?.closest?.('[data-entry-id]')?.getAttribute('data-entry-id')
        const targetEntry = open?.kind === 'details'
          ? open.entry
          : (activeEntryId ? answer.entries.find(en => en.id === activeEntryId) : null) ?? selectedEntry
        if (targetEntry && targetEntry.ref.kind === 'item') {
          e.preventDefault()
          setOpen(null)
          void deleteCalendarItemRef.current(targetEntry)
        }
        return
      }
      if (open) return
      const key = e.key.toLowerCase()
      if (key === 't') goToday()
      else if (key === 'j' || key === 'n' || e.key === 'ArrowRight') page(1)
      else if (key === 'k' || key === 'p' || e.key === 'ArrowLeft') page(-1)
      else if (key === 'm') changeView('month')
      else if (key === 'w') changeView('week')
      else if (key === 'd') changeView('day')
      else if (key === 'y') changeView('year')
      else if (key === 'u') changeView('custom')
      else if (key === 'a') changeView('agenda')
      else if (e.key === '/') {
        searchInputRef.current?.focus()
        searchInputRef.current?.select()
      }
      else if (e.key === '?') setOpen({ kind: 'shortcuts', at: { x: Math.max(24, window.innerWidth - 320), y: 64 } })
      else if (key === 'c') setOpen({ kind: 'quick', target: { day: today, minutes: null, allDayRow: false }, at: { x: 240, y: 88 } })
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, managing, trashOpen, goToday, page, changeView, today, selectedEntry, answer.entries, selectedIds.size, selectedEntries, clearSelection, activeFilterCount, clearAllFilters, advSearch.query])

  const workspaceColor = useMemo(() => new Map(workspaceList.map(w => [w.slug, w.color])), [workspaceList])
  const workspaceName = useMemo(() => new Map(workspaceList.map(w => [w.slug, w.name])), [workspaceList])

  const move = useCallback(async (entry: CalendarEntry, due: number) => {
    if (entry.ref.kind !== 'item') return
    const itemId = entry.ref.id
    // drawn where it was dropped at once; the answer from main replaces it
    setAnswer(a => ({ ...a, entries: a.entries.map(e => (e.id === entry.id ? { ...e, start: due, allDay: isAllDay(due) } : e)) }))
    const result = await calendarApi.move(itemId, due)
    if (!result.ok) {
      toast(`Couldn't move "${entry.title}": ${result.reason}`, { type: 'error' })
      void load()
      return
    }
    const previous = result.value.previous
    toast(`Moved "${entry.title}" to ${dueText(due)}`, {
      action: previous === null ? undefined : {
        label: 'Undo',
        onClick: () => { void calendarApi.move(itemId, previous).then(() => load()) }
      }
    })
    void load()
  }, [load, toast])

  const settleNudge = useCallback(() => {
    const run = nudging.current
    if (!run) return
    clearTimeout(run.timer)
    nudging.current = null
    if (run.due !== run.entry.start) void move(run.entry, run.due)
  }, [move])

  // the timer always settles with the latest move, which reloads the page on screen now
  useEffect(() => { settleRef.current = settleNudge }, [settleNudge])
  useEffect(() => () => settleRef.current(), [])

  const nudge = useCallback((entry: CalendarEntry, direction: Nudge, inGrid: boolean) => {
    if (nudging.current && nudging.current.entry.id !== entry.id) settleRef.current()
    const run = nudging.current
    const due = nudgedDue(run?.due ?? entry.start, direction, inGrid)
    if (run) clearTimeout(run.timer)
    nudging.current = { entry: run?.entry ?? entry, due, timer: setTimeout(() => settleRef.current(), CALENDAR_NUDGE_SETTLE_MS) }
    setAnswer(a => ({ ...a, entries: a.entries.map(e => (e.id === entry.id ? { ...e, start: due, allDay: isAllDay(due) } : e)) }))
    refocus.current = { id: entry.id, until: Date.now() + REFOCUS_MS }
    // off the page: saved now, then the page follows it there
    const day = entryDay({ start: due, allDay: isAllDay(due) })
    if (!days.some(d => sameDay(d, day))) {
      settleRef.current()
      setAnchor(day)
    }
  }, [days])

  // the chip was drawn again in its new cell; focus goes with it
  useEffect(() => {
    const target = refocus.current
    if (!target) return
    if (Date.now() > target.until) {
      refocus.current = null
      return
    }
    const chip = [...document.querySelectorAll<HTMLElement>('.cal-view [data-entry-id]')].find(el => el.dataset.entryId === target.id)
    if (!chip) return
    refocus.current = null
    if (document.activeElement !== chip) chip.focus()
  }, [answer, days])

  const openItemDrawer = useCallback((entry: CalendarEntry) => {
    if (entry.ref.kind !== 'item') return
    const kind: 'card' | 'task' = entry.detail === 'Task' ? 'task' : 'card'
    const id = entry.ref.id
    const ctx = entry.workspace ?? activeWorkspace
    setOpen(null)
    void itemsApi.readItems(ctx, kind).then(list => {
      const found = list.find(i => i.id === id)
      setActiveDrawer({ kind, id, item: found })
    }).catch(() => {
      setActiveDrawer({ kind, id })
    })
  }, [activeWorkspace])

  const toggleItemDone = useCallback(async (entry: CalendarEntry): Promise<void> => {
    if (entry.ref.kind !== 'item') return
    const nextStatus = entry.state === 'done' ? 'open' : 'done'
    setAnswer(prev => ({
      ...prev,
      entries: prev.entries.map(e => (e.id === entry.id ? { ...e, state: nextStatus === 'done' ? 'done' : 'open' } : e))
    }))
    await itemsApi.updateItem(entry.ref.id, { status: nextStatus })
    toast(nextStatus === 'done' ? `Completed "${entry.title}"` : `Reopened "${entry.title}"`)
    void load()
  }, [load, toast])

  const reschedulePreset = useCallback(async (entry: CalendarEntry, preset: 'today' | 'tomorrow' | 'next-week'): Promise<void> => {
    const offset = preset === 'today' ? 0 : preset === 'tomorrow' ? 1 : 7
    const targetDay = localDayOf(Date.now() + offset * DAY_MS)
    const due = isAllDay(entry.start) ? allDay(targetDay) : dueForDrop(entry.start, { day: targetDay, minutes: null, allDayRow: false })
    await move(entry, due)
  }, [move])

  const openEntrySource = useCallback((entry: CalendarEntry): void => {
    if (entry.ref.kind !== 'item') return
    if (entry.workspace && entry.workspace !== activeWorkspace) setWorkspace(entry.workspace)
    selectItem(entry.ref.id)
    setRightPanelContent('item-detail')
  }, [activeWorkspace, selectItem, setRightPanelContent, setWorkspace])

  const actions: CalendarActions = useMemo(() => ({
    open: (entry, anchorEl) => {
      setSelectedEntry(entry)
      if (entry.ref.kind === 'item') {
        openItemDrawer(entry)
      } else if (entry.ref.kind === 'renewal') {
        setPendingRenewalId(entry.ref.id)
        setView('renewals')
      } else {
        setOpen({ kind: 'details', entry, at: below(anchorEl) })
      }
    },
    contextMenu: (entry, at) => {
      setSelectedEntry(entry)
      setOpen({ kind: 'menu', entry, at })
    },
    showDay: (day, anchorEl) => setOpen({ kind: 'day', day, at: below(anchorEl) }),
    add: (target, at) => {
      const initialTime = target.minutes != null && !target.allDayRow
        ? `${String(Math.floor(target.minutes / 60)).padStart(2, '0')}:${String(target.minutes % 60).padStart(2, '0')}`
        : undefined
      setOpen({ kind: 'quick', target, at, initialTime })
    },
    drop: (target, event) => {
      const unscheduledId = event.dataTransfer.getData('application/x-checkpoint-unscheduled-item')
      if (unscheduledId) {
        event.preventDefault()
        const due = dueForNew(target)
        void calendarApi.move(unscheduledId, due).then(res => {
          if (res.ok) {
            toast(`Scheduled "${res.value.item.title}"`)
            void load()
          }
        })
        return
      }
      const id = event.dataTransfer.getData(DRAG_TYPE)
      const entry = answer.entries.find(e => e.id === id)
      if (!entry || !entry.movable) return
      event.preventDefault()
      const due = dueForDrop(entry.start, target)
      if (due !== entry.start) void move(entry, due)
    },
    nudge,
    toggleDone: entry => { void toggleItemDone(entry) },
    reschedule: (entry, preset) => { void reschedulePreset(entry, preset) },
    isSelected: entryId => selectedIds.has(entryId),
    hasSelection: () => selectedIds.size > 0,
    toggleSelect,
    deleteEntries: (entries, label) => { void deleteCalendarItemsRef.current(entries, label) },
    resize: (entry, durationMinutes) => {
      if (entry.ref.kind !== 'item') return
      const itemId = entry.ref.id
      const mins = Math.max(15, Math.round(durationMinutes))
      setAnswer(prev => ({
        ...prev,
        entries: prev.entries.map(e => (e.id === entry.id ? { ...e, end: e.start + mins * MINUTE } : e))
      }))
      void (async () => {
        const ws = entry.workspace ?? activeWorkspace
        const [tasks, cards] = await Promise.all([
          itemsApi.readItems(ws, 'task').catch(() => []),
          itemsApi.readItems(ws, 'card').catch(() => [])
        ])
        const existing = [...tasks, ...cards].find(i => i.id === itemId)
        let meta: Record<string, unknown> = {}
        try {
          if (existing?.metadata) meta = JSON.parse(existing.metadata) as Record<string, unknown>
        } catch {
          // ignore malformed metadata
        }
        meta.durationMinutes = mins
        await itemsApi.updateItem(itemId, { metadata: JSON.stringify(meta) })
        void load()
      })()
    },
    colorOf: entry => {
      if (entry.colorLabel?.color) return entry.colorLabel.color
      if (entry.color) return entry.color
      if (entry.calendarId) {
        const cal = visibleCalendarSet.get(entry.calendarId)
        if (cal) return cal.color
      }
      if (allWorkspaces && entry.workspace) return workspaceColor.get(entry.workspace) ?? `var(--cal-layer-${entry.layer})`
      if (entry.layer === 'due') return 'var(--color-surface-offset)'
      return `var(--cal-layer-${entry.layer})`
    },
    workspaceLabel: entry => (allWorkspaces && entry.workspace ? workspaceName.get(entry.workspace) ?? entry.workspace : null)
  }), [activeWorkspace, answer.entries, allWorkspaces, load, move, nudge, openItemDrawer, reschedulePreset, selectedIds, setPendingRenewalId, setView, toast, toggleItemDone, toggleSelect, visibleCalendarSet, workspaceColor, workspaceName])

  const addFromCalendar = async (target: DropTarget, input: QuickAddSubmit): Promise<boolean> => {
    const baseDue = input.dueOverride ?? dueForNew(target)
    if (input.repeat) {
      const ruleRes = await recurrenceApi.create({
        context: input.context,
        title: input.title,
        type: input.type,
        rule: { ...input.repeat, startAt: input.repeat.startAt ?? baseDue }
      })
      if (!ruleRes) {
        toast(`Couldn't create repeating ${input.type}`, { type: 'error' })
        return false
      }
      toast(`Added repeating "${input.title}"`)
      void load()
      return true
    }

    const datesToAdd: number[] = []
    const count = 1 + (input.extraDays ?? 0)
    for (let i = 0; i < count; i++) datesToAdd.push(baseDue + i * DAY_MS)
    if (input.extraDates) {
      for (const d of input.extraDates) {
        if (!datesToAdd.includes(d)) datesToAdd.push(d)
      }
    }

    let firstTitle = input.title
    for (const due of datesToAdd) {
      const result = await calendarApi.quickAdd({
        title: input.title,
        type: input.type,
        context: input.context,
        due,
        ...(input.durationMinutes ? { durationMinutes: input.durationMinutes } : {}),
        ...(input.color ? { color: input.color } : {}),
        ...(input.notes ? { notes: input.notes } : {}),
        ...(input.reminderMinutes !== undefined ? { reminderMinutes: input.reminderMinutes } : {}),
        ...(input.calendarId ? { calendarId: input.calendarId } : {}),
        ...(input.colorLabel ? { colorLabel: input.colorLabel } : {}),
        ...(input.eventKind ? { eventKind: input.eventKind } : {}),
        ...(input.location ? { location: input.location } : {}),
        ...(input.conferencingLink ? { conferencingLink: input.conferencingLink } : {}),
        ...(input.attachments ? { attachments: input.attachments } : {}),
        ...(input.guests ? { guests: input.guests } : {}),
        ...(input.autoDeclineConflicts !== undefined ? { autoDeclineConflicts: input.autoDeclineConflicts } : {})
      })
      if (!result.ok) {
        toast(`Couldn't add it: ${result.reason}`, { type: 'error' })
        return false
      }
      firstTitle = result.value.title
    }
    toast(datesToAdd.length > 1 ? `Added "${firstTitle}" across ${datesToAdd.length} dates` : `Added "${firstTitle}"`)
    void load()
    return true
  }

  const updateItemDetails = async (
    entry: CalendarEntry,
    patch: EntryDetailsPatch
  ): Promise<void> => {
    if (entry.ref.kind !== 'item') return
    const itemId = entry.ref.id
    const dbPatch: Record<string, unknown> = {}
    if (patch.notes !== undefined) dbPatch.body = patch.notes
    if (patch.dueAt !== undefined) {
      dbPatch.due_at = patch.dueAt
    } else if (patch.allDay) {
      dbPatch.due_at = allDay(entryDay(entry))
    } else if (patch.timeStr) {
      const [hh, mm] = patch.timeStr.split(':').map(Number)
      if (Number.isFinite(hh) && Number.isFinite(mm)) {
        const d = entryDay(entry)
        dbPatch.due_at = new Date(d.year, d.month, d.day, hh, mm, 0, 0).getTime()
      }
    }
    const touchesMeta =
      patch.color !== undefined ||
      patch.reminderMinutes !== undefined ||
      patch.reminders !== undefined ||
      patch.availability !== undefined ||
      patch.calendarId !== undefined ||
      patch.colorLabel !== undefined ||
      patch.eventKind !== undefined ||
      patch.location !== undefined ||
      patch.conferencingLink !== undefined ||
      patch.attachments !== undefined ||
      patch.guests !== undefined ||
      patch.autoDeclineConflicts !== undefined
    if (touchesMeta) {
      const items = await itemsApi.readItems(entry.workspace ?? activeWorkspace, 'task').catch(() => [])
      const cards = await itemsApi.readItems(entry.workspace ?? activeWorkspace, 'card').catch(() => [])
      const existing = [...items, ...cards].find(i => i.id === itemId)
      let meta: Record<string, unknown> = {}
      try {
        if (existing?.metadata) meta = JSON.parse(existing.metadata) as Record<string, unknown>
      } catch {
        // ignore
      }
      if (patch.color !== undefined) {
        delete meta.calendarColor
        delete meta.coverColor
        if (patch.color === null) {
          delete meta.cover
        } else {
          const prevSize = (meta.cover as { size?: unknown } | undefined)?.size === 'full' ? 'full' : 'header'
          meta.cover = { type: 'color', value: patch.color, size: prevSize }
        }
      }
      if (patch.reminders !== undefined) {
        if (patch.reminders.length > 0) meta.reminders = patch.reminders
        else delete meta.reminders
        delete meta.reminderMinutes
      } else if (patch.reminderMinutes === null) {
        delete meta.reminderMinutes
      } else if (patch.reminderMinutes !== undefined) {
        meta.reminderMinutes = patch.reminderMinutes
      }
      if (patch.availability !== undefined) meta.availability = patch.availability
      if (patch.calendarId !== undefined) meta.calendarId = patch.calendarId
      if (patch.colorLabel === null) delete meta.colorLabel
      else if (patch.colorLabel !== undefined) meta.colorLabel = patch.colorLabel
      if (patch.eventKind !== undefined) {
        meta.eventKind = patch.eventKind
        if (patch.eventKind === 'focus' || patch.eventKind === 'ooo') meta.availability = 'busy'
      }
      if (patch.location !== undefined) meta.location = patch.location
      if (patch.conferencingLink !== undefined) meta.conferencingLink = patch.conferencingLink
      if (patch.attachments !== undefined) meta.attachments = patch.attachments
      if (patch.guests !== undefined) meta.guests = patch.guests
      if (patch.autoDeclineConflicts !== undefined) meta.autoDeclineConflicts = patch.autoDeclineConflicts
      dbPatch.metadata = JSON.stringify(meta)
    }
    applyOptimisticItemPatch(itemId, dbPatch as Partial<import('../../../shared/types').Item>)
    await itemsApi.updateItem(itemId, dbPatch as Parameters<typeof itemsApi.updateItem>[1])
    toast(`Updated "${entry.title}"`)
    void load()
  }

  const startFocusForEntry = (entry: CalendarEntry): void => {
    if (entry.ref.kind !== 'item') return
    const store = useAppStore.getState()
    if (entry.workspace && entry.workspace !== activeWorkspace) {
      store.setWorkspace(entry.workspace)
    }
    const mins = !entry.allDay && entry.end && entry.end > entry.start
      ? Math.round((entry.end - entry.start) / 60_000)
      : null
    store.setPreselectedTaskId(entry.ref.id)
    store.setPreselectedFocusMinutes(mins)
    setView('focus')
  }

  const duplicateCalendarItem = async (entry: CalendarEntry): Promise<void> => {
    if (entry.ref.kind !== 'item') return
    const result = await calendarApi.quickAdd({
      title: `${entry.title} (copy)`,
      type: 'task',
      context: entry.workspace ?? activeWorkspace,
      due: entry.start,
      color: entry.color ?? undefined,
      notes: entry.notes
    })
    if (result.ok) {
      toast(`Duplicated "${entry.title}"`)
      void load()
    }
  }

  const renameCalendarItem = async (entry: CalendarEntry, newTitle: string): Promise<void> => {
    if (entry.ref.kind !== 'item') return
    await itemsApi.updateItem(entry.ref.id, { title: newTitle })
    toast(`Renamed to "${newTitle}"`)
    void load()
  }

  const convertEntryType = async (entry: CalendarEntry, targetType: 'task' | 'card'): Promise<void> => {
    if (entry.ref.kind !== 'item') return
    const nextStatus = entry.state === 'done'
      ? 'done'
      : targetType === 'card'
        ? (DEFAULT_COLUMNS[0]?.id ?? 'todo')
        : 'open'
    await itemsApi.updateItem(entry.ref.id, { type: targetType, status: nextStatus })
    window.dispatchEvent(new Event('kanban-refresh'))
    toast(targetType === 'card' ? `Moved "${entry.title}" to board as card` : `Moved "${entry.title}" to tasks`)
    void load()
  }

  const createFromEvent = async (entry: CalendarEntry, targetType: 'task' | 'card'): Promise<void> => {
    const res = await calendarApi.quickAdd({
      title: entry.title,
      type: targetType,
      context: entry.workspace ?? activeWorkspace,
      due: entry.start,
      ...(entry.end && entry.end > entry.start ? { durationMinutes: Math.max(15, Math.round((entry.end - entry.start) / 60_000)) } : {}),
      ...(entry.notes ? { notes: entry.notes } : {})
    })
    if (res.ok) {
      window.dispatchEvent(new Event('kanban-refresh'))
      toast(targetType === 'card' ? `Created card "${entry.title}"` : `Created task "${entry.title}"`)
      void load()
    }
  }

  const updateItemPriority = async (entry: CalendarEntry, priority: number): Promise<void> => {
    if (entry.ref.kind !== 'item') return
    await itemsApi.updateItem(entry.ref.id, { priority: priority as import('../../../shared/types').ItemPriority })
    toast('Updated priority')
    void load()
  }

  const applyOptimisticItemPatch = useCallback((id: string, patch: Partial<import('../../../shared/types').Item>) => {
    setAnswer(prev => ({
      ...prev,
      entries: prev.entries.map(e => {
        if (e.ref.kind !== 'item' || e.ref.id !== id) return e
        const next: CalendarEntry = { ...e }
        if (typeof patch.title === 'string') next.title = patch.title
        if (typeof patch.priority === 'number') {
          if (patch.priority > 0) next.priority = patch.priority
          else delete next.priority
        }
        if (typeof patch.body === 'string') next.notes = patch.body
        if (Array.isArray(patch.tags)) {
          if (patch.tags.length > 0) next.tags = patch.tags
          else delete next.tags
        }
        if (typeof patch.due_at === 'number') {
          next.start = patch.due_at
          next.allDay = isAllDay(patch.due_at)
        }
        if (typeof patch.metadata === 'string') {
          try {
            const meta = JSON.parse(patch.metadata) as Record<string, unknown>
            const cov = meta.cover as { type?: unknown; value?: unknown; size?: unknown } | undefined
            const lbl = meta.colorLabel as ColorLabel | undefined
            if (lbl && typeof lbl.name === 'string' && typeof lbl.color === 'string') {
              next.colorLabel = lbl
              next.color = lbl.color
            } else {
              if (meta.colorLabel === null || meta.colorLabel === undefined) delete next.colorLabel
              if (cov?.type === 'color' && typeof cov.value === 'string' && cov.value) {
                next.color = cov.value
                next.coverMode = cov.size === 'full' ? 'full' : 'header'
              } else if (typeof meta.calendarColor === 'string' && meta.calendarColor) {
                next.color = meta.calendarColor
                next.coverMode = 'header'
              } else if (typeof meta.coverColor === 'string' && meta.coverColor) {
                next.color = meta.coverColor
                next.coverMode = 'header'
              } else {
                next.color = null
                delete next.coverMode
              }
            }
            if (typeof meta.calendarId === 'string') next.calendarId = meta.calendarId
            if (meta.eventKind === 'task' || meta.eventKind === 'event' || meta.eventKind === 'focus' || meta.eventKind === 'ooo') {
              next.eventKind = meta.eventKind
            }
            if (meta.availability === 'busy' || meta.availability === 'free') next.availability = meta.availability
            if (typeof meta.location === 'string') next.location = meta.location
            if (typeof meta.conferencingLink === 'string') next.conferencingLink = meta.conferencingLink
            if (Array.isArray(meta.attachments)) next.attachments = meta.attachments as CalendarEntry['attachments']
            if (Array.isArray(meta.guests)) next.guests = meta.guests as CalendarEntry['guests']
            if (typeof meta.autoDeclineConflicts === 'boolean') next.autoDeclineConflicts = meta.autoDeclineConflicts
            const durMin = typeof meta.durationMinutes === 'number' && meta.durationMinutes > 0
              ? meta.durationMinutes
              : typeof meta.estimate === 'number' && meta.estimate > 0
                ? Math.round(meta.estimate * 60)
                : null
            next.end = !next.allDay && durMin ? next.start + durMin * MINUTE : null
          } catch {
            // ignore
          }
        }
        return next
      })
    }))
  }, [])

  const trashedRef = useRef<TrashedCalendarEntry[]>([])
  trashedRef.current = trashedItems

  const restoreFromTrash = useCallback(async (id: string): Promise<void> => {
    const target = trashedRef.current.find(t => t.id === id)
    setTrashedItems(prev => {
      const next = prev.filter(t => t.id !== id)
      void setJsonSetting(TRASH_SETTING, next)
      return next
    })
    if (!target) return
    await itemsApi.updateItem(target.id, {
      status: target.status || 'open',
      ...(target.metadata ? { metadata: target.metadata } : {})
    }).catch(async () => {
      await itemsApi.createItem({
        type: target.type,
        context: target.context,
        title: target.title,
        body: target.body,
        status: target.status || 'open',
        priority: target.priority as import('../../../shared/types').ItemPriority,
        position: Date.now(),
        due_at: target.dueAt,
        metadata: target.metadata ?? '{}'
      })
    })
    window.dispatchEvent(new Event('kanban-refresh'))
    toast(`Restored "${target.title}"`)
    void load()
  }, [load, toast])

  const restoreManyFromTrash = useCallback(async (ids: string[]): Promise<void> => {
    const idSet = new Set(ids)
    const targets = trashedRef.current.filter(t => idSet.has(t.id))
    if (targets.length === 0) return
    setTrashedItems(prev => {
      const next = prev.filter(t => !idSet.has(t.id))
      void setJsonSetting(TRASH_SETTING, next)
      return next
    })
    await Promise.all(targets.map(target =>
      itemsApi.updateItem(target.id, {
        status: target.status || 'open',
        ...(target.metadata ? { metadata: target.metadata } : {})
      }).catch(async () => {
        await itemsApi.createItem({
          type: target.type,
          context: target.context,
          title: target.title,
          body: target.body,
          status: target.status || 'open',
          priority: target.priority as import('../../../shared/types').ItemPriority,
          position: Date.now(),
          due_at: target.dueAt,
          metadata: target.metadata ?? '{}'
        })
      })
    ))
    window.dispatchEvent(new Event('kanban-refresh'))
    toast(`Restored ${targets.length} item${targets.length === 1 ? '' : 's'}`)
    void load()
  }, [load, toast])

  const purgeFromTrash = useCallback(async (id: string): Promise<void> => {
    setTrashedItems(prev => {
      const next = prev.filter(t => t.id !== id)
      void setJsonSetting(TRASH_SETTING, next)
      return next
    })
    await itemsApi.deleteItem(id).catch(() => {})
    toast('Deleted permanently')
  }, [toast])

  const emptyTrash = useCallback(async (): Promise<void> => {
    const ids = trashedItems.map(t => t.id)
    setTrashedItems([])
    await setJsonSetting(TRASH_SETTING, [])
    await Promise.all(ids.map(id => itemsApi.deleteItem(id).catch(() => {})))
    toast('Emptied Trash')
  }, [trashedItems, toast])

  const deleteCalendarItem = useCallback(async (entry: CalendarEntry): Promise<void> => {
    if (entry.ref.kind !== 'item') return
    const itemId = entry.ref.id
    const ws = entry.workspace ?? activeWorkspace
    const [tasks, cards] = await Promise.all([
      itemsApi.readItems(ws, 'task').catch(() => []),
      itemsApi.readItems(ws, 'card').catch(() => [])
    ])
    const existing = [...tasks, ...cards].find(i => i.id === itemId)
    const trashed: TrashedCalendarEntry = {
      id: itemId,
      title: existing?.title ?? entry.title,
      context: existing?.context ?? ws,
      type: existing?.type === 'card' ? 'card' : 'task',
      status: existing?.status ?? (entry.state === 'done' ? 'done' : 'open'),
      priority: existing?.priority ?? entry.priority ?? 0,
      dueAt: existing?.due_at ?? entry.start,
      body: existing?.body ?? entry.notes ?? '',
      metadata: existing?.metadata ?? null,
      deletedAt: Date.now()
    }
    setTrashedItems(prev => {
      const next = [trashed, ...prev.filter(t => t.id !== itemId)].slice(0, 100)
      void setJsonSetting(TRASH_SETTING, next)
      return next
    })
    setAnswer(prev => ({ ...prev, entries: prev.entries.filter(e => e.id !== entry.id) }))
    await itemsApi.updateItem(itemId, { status: 'archived' })
    window.dispatchEvent(new Event('kanban-refresh'))
    toast(`Moved "${entry.title}" to Trash`, {
      action: {
        label: 'Undo',
        onClick: () => { void restoreFromTrash(itemId) }
      }
    })
    void load()
  }, [activeWorkspace, load, restoreFromTrash, toast])

  deleteCalendarItemRef.current = deleteCalendarItem

  const deleteCalendarItems = useCallback(async (entries: CalendarEntry[], label?: string): Promise<void> => {
    const seen = new Set<string>()
    const items = entries.filter(e => {
      if (e.ref.kind !== 'item') return false
      if (seen.has(e.ref.id)) return false
      seen.add(e.ref.id)
      return true
    })
    if (items.length === 0) return
    if (items.length === 1 && !label) {
      clearSelection()
      await deleteCalendarItem(items[0])
      return
    }
    const workspaces = Array.from(new Set(items.map(e => e.workspace ?? activeWorkspace)))
    const existingById = new Map<string, Awaited<ReturnType<typeof itemsApi.readItems>>[number]>()
    await Promise.all(workspaces.map(async ws => {
      const [tasks, cards] = await Promise.all([
        itemsApi.readItems(ws, 'task').catch(() => []),
        itemsApi.readItems(ws, 'card').catch(() => [])
      ])
      for (const item of [...tasks, ...cards]) existingById.set(item.id, item)
    }))
    const nowMs = Date.now()
    const trashedBatch: TrashedCalendarEntry[] = items.map(entry => {
      const itemId = entry.ref.kind === 'item' ? entry.ref.id : entry.id
      const ws = entry.workspace ?? activeWorkspace
      const existing = existingById.get(itemId)
      return {
        id: itemId,
        title: existing?.title ?? entry.title,
        context: existing?.context ?? ws,
        type: existing?.type === 'card' ? 'card' : 'task',
        status: existing?.status ?? (entry.state === 'done' ? 'done' : 'open'),
        priority: existing?.priority ?? entry.priority ?? 0,
        dueAt: existing?.due_at ?? entry.start,
        body: existing?.body ?? entry.notes ?? '',
        metadata: existing?.metadata ?? null,
        deletedAt: nowMs
      }
    })
    const removedItemIds = new Set(trashedBatch.map(t => t.id))
    const removedEntryIds = new Set(items.map(e => e.id))
    setTrashedItems(prev => {
      const next = [...trashedBatch, ...prev.filter(t => !removedItemIds.has(t.id))].slice(0, 100)
      void setJsonSetting(TRASH_SETTING, next)
      return next
    })
    setAnswer(prev => ({
      ...prev,
      entries: prev.entries.filter(e => !removedEntryIds.has(e.id) && !(e.ref.kind === 'item' && removedItemIds.has(e.ref.id)))
    }))
    setSelectedIds(prev => {
      if (prev.size === 0) return prev
      const next = new Set(prev)
      for (const id of removedEntryIds) next.delete(id)
      return next
    })
    await Promise.all(trashedBatch.map(t => itemsApi.updateItem(t.id, { status: 'archived' }).catch(() => {})))
    window.dispatchEvent(new Event('kanban-refresh'))
    const restoredIds = trashedBatch.map(t => t.id)
    toast(
      label
        ? `Moved ${trashedBatch.length} items from ${label} to Trash`
        : `Moved ${trashedBatch.length} items to Trash`,
      {
        action: {
          label: 'Undo',
          onClick: () => { void restoreManyFromTrash(restoredIds) }
        }
      }
    )
    void load()
  }, [activeWorkspace, clearSelection, deleteCalendarItem, load, restoreManyFromTrash, toast])

  deleteCalendarItemsRef.current = deleteCalendarItems

  const bulkMarkDone = useCallback(async (entries: CalendarEntry[]): Promise<void> => {
    const items = entries.filter(e => e.ref.kind === 'item')
    if (items.length === 0) return
    const allDone = items.every(e => e.state === 'done')
    const nextStatus = allDone ? 'open' : 'done'
    const ids = new Set(items.map(e => e.id))
    setAnswer(prev => ({
      ...prev,
      entries: prev.entries.map(e => (ids.has(e.id) ? { ...e, state: nextStatus === 'done' ? 'done' : 'open' } : e))
    }))
    clearSelection()
    await Promise.all(items.map(e => (e.ref.kind === 'item' ? itemsApi.updateItem(e.ref.id, { status: nextStatus }).catch(() => {}) : Promise.resolve())))
    toast(nextStatus === 'done' ? `Completed ${items.length} item${items.length === 1 ? '' : 's'}` : `Reopened ${items.length} item${items.length === 1 ? '' : 's'}`)
    void load()
  }, [clearSelection, load, toast])

  const bulkRescheduleToday = useCallback(async (entries: CalendarEntry[]): Promise<void> => {
    const items = entries.filter(e => e.ref.kind === 'item' && e.movable)
    if (items.length === 0) return
    const targetDay = localDayOf(Date.now())
    clearSelection()
    await Promise.all(items.map(entry => {
      if (entry.ref.kind !== 'item') return Promise.resolve()
      const due = isAllDay(entry.start) ? allDay(targetDay) : dueForDrop(entry.start, { day: targetDay, minutes: null, allDayRow: false })
      return calendarApi.move(entry.ref.id, due).catch(() => {})
    }))
    toast(`Moved ${items.length} item${items.length === 1 ? '' : 's'} to Today`)
    void load()
  }, [clearSelection, load, toast])

  const openRepeats = (entry: CalendarEntry): void => {
    setOpen(null)
    if (entry.workspace && entry.workspace !== activeWorkspace) setWorkspace(entry.workspace)
    setPendingRecurring(true)
    setView('backlog')
  }

  const dayEntries = (day: CalendarDay): CalendarEntry[] => {
    const cell = contents.get(dayKey(day))
    return [...(cell?.entries ?? []), ...(cell?.counts.log ?? []), ...(cell?.counts.commits ?? [])]
  }

  const handleSetWorkingLocation = useCallback((dk: string, loc: WorkingLocationEntry | null) => {
    setWorkingLocations(prev => {
      const next = { ...prev }
      if (loc) next[dk] = loc
      else delete next[dk]
      void setJsonSetting(WORKING_LOCATIONS_SETTING, next)
      return next
    })
  }, [])

  const handleDragCreate = useCallback((day: CalendarDay, startMin: number, endMin: number, at: { x: number; y: number }) => {
    const hh = String(Math.floor(startMin / 60)).padStart(2, '0')
    const mm = String(startMin % 60).padStart(2, '0')
    const dur = Math.max(15, endMin - startMin)
    setOpen({ kind: 'quick', target: { day, minutes: startMin, allDayRow: false }, at, initialTime: `${hh}:${mm}`, initialDuration: dur, expandMore: true })
  }, [])

  const showMonthGrid = view === 'month' || (view === 'custom' && customSpan.unit === 'weeks')
  const showTimeGrid = view === 'week' || view === 'day' || (view === 'custom' && customSpan.unit === 'days')
  const title = titleOf(view, anchor, days)

  return (
    <CalendarActionsContext.Provider value={actions}>
      <div
        className="cal-view"
        data-dragging={dragging ? 'true' : undefined}
        onDragStart={e => { if (isEntryDrag(e)) setDragging(true) }}
        onDragEnd={() => setDragging(false)}
        onDrop={() => setDragging(false)}
      >
        <div className="cal-toolbar">
          <div className="cal-toolbar-group">
            <button
              type="button"
              className="btn-ghost"
              aria-label={sidebarOpen ? 'Hide calendar sidebar' : 'Show calendar sidebar'}
              aria-pressed={sidebarOpen}
              title="Toggle mini-calendar & layers"
              onClick={() => setSidebarOpen(v => { void setBoolSetting(SIDEBAR_OPEN_SETTING, !v); return !v })}
            >
              <PanelLeft size={16} aria-hidden="true" />
            </button>
            <button type="button" className="btn-secondary" onClick={goToday} title="Today (T)">Today</button>
            <button type="button" className="btn-ghost" onClick={() => page(-1)} aria-label="Back" title="Back (K)">
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button type="button" className="btn-ghost" onClick={() => page(1)} aria-label="Forward" title="Forward (J)">
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <h1 className="cal-title" aria-live="polite">{title}</h1>
          </div>

          <div className="cal-segmented" role="radiogroup" aria-label="View">
            {VIEWS.map(v => (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={view === v.id}
                className="cal-segmented-btn"
                title={`${v.label} (${v.key})`}
                onClick={() => changeView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>

          <div className="cal-toolbar-group">
            <div className="cal-search-group">
              <div className="cal-search-wrap">
                <Search size={12} aria-hidden="true" className="cal-search-icon" />
                <input
                  ref={searchInputRef}
                  type="search"
                  className="cal-input cal-search-input"
                  aria-label="Filter calendar"
                  placeholder="Filter… (/)"
                  value={advSearch.query}
                  onChange={e => setAdvSearch(prev => ({ ...prev, query: e.target.value }))}
                />
                {advSearch.query && (
                  <button
                    type="button"
                    className="cal-search-clear"
                    aria-label="Clear search"
                    title="Clear search (Esc)"
                    onClick={() => setAdvSearch(prev => ({ ...prev, query: '' }))}
                  >
                    <X size={11} aria-hidden="true" />
                  </button>
                )}
              </div>
              <button
                type="button"
                className="btn-ghost cal-filters-btn"
                aria-label="Advanced search"
                title="Advanced search filters"
                aria-pressed={activeFilterCount > 0}
                data-active={activeFilterCount > 0 ? 'true' : undefined}
                onClick={e => setOpen({ kind: 'advSearch', at: below(e.currentTarget) })}
              >
                <span>Filters</span>
                {activeFilterCount > 0 && <span className="cal-filter-badge">{activeFilterCount}</span>}
              </button>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  className="cal-filter-clear-btn"
                  aria-label="Clear all calendar filters"
                  title="Clear active filters (Esc)"
                  onClick={clearAllFilters}
                >
                  Clear
                </button>
              )}
            </div>
            <button
              type="button"
              className="btn-ghost"
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              aria-expanded={open?.kind === 'shortcuts'}
              onMouseDown={e => e.stopPropagation()}
              onClick={e => {
                const at = below(e.currentTarget)
                setOpen(prev => (prev?.kind === 'shortcuts' ? null : { kind: 'shortcuts', at }))
              }}
            >
              <Keyboard size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="btn-ghost"
              title="View options"
              onClick={e => setOpen({ kind: 'prefs', at: below(e.currentTarget) })}
            >
              <span className="row-4px"><SlidersHorizontal size={14} aria-hidden="true" />View</span>
            </button>
            <button type="button" className="btn-ghost" onClick={() => setManaging(true)}>
              <span className="row-4px"><CalendarDays size={14} aria-hidden="true" />Calendars</span>
            </button>
            <button type="button" className="btn-primary" onClick={e => {
              const r = e.currentTarget.getBoundingClientRect()
              actions.add({ day: today, minutes: null, allDayRow: false }, { x: r.left, y: r.bottom + 4 })
            }}>
              <span className="row-4px"><Plus size={14} aria-hidden="true" />New</span>
            </button>
          </div>
        </div>

        <div className="cal-main-split">
          {sidebarOpen && (
            <CalendarSidebar
              anchor={anchor}
              today={today}
              weekStart={weekStart}
              layers={layers}
              calendars={calendars}
              colorLabels={colorLabels}
              trashedCount={trashedItems.length}
              quickFilter={quickFilter}
              allWorkspaces={allWorkspaces}
              unscheduled={unscheduled}
              onSelectDay={day => setAnchor(day)}
              onToggleLayer={toggleLayer}
              onToggleCalendar={calId => {
                setCalendars(prev => {
                  const next = prev.map(c => (c.id === calId ? { ...c, visible: !c.visible } : c))
                  void setJsonSetting(CALENDARS_SETTING, next)
                  return next
                })
              }}
              onAddCalendar={(name, color) => {
                const next = [...calendars, { id: `cal-${Date.now().toString(36)}`, name, color, visible: true }]
                setCalendars(next)
                void setJsonSetting(CALENDARS_SETTING, next)
              }}
              onAddColorLabel={(name, color) => {
                const next = [...colorLabels, { id: `lbl-${Date.now().toString(36)}`, name, color }]
                setColorLabels(next)
                void setJsonSetting(COLOR_LABELS_SETTING, next)
              }}
              onSelectColorLabelFilter={labelId => {
                setAdvSearch(prev => ({ ...prev, colorLabelId: prev.colorLabelId === labelId ? '' : labelId }))
              }}
              onOpenTrash={() => setTrashOpen(true)}
              onQuickFilter={setQuickFilter}
              onToggleAllWorkspaces={toggleAll}
              onScheduleTask={(item, day) => {
                void calendarApi.move(item.id, allDay(day)).then(res => {
                  if (res.ok) {
                    toast(`Scheduled "${item.title}" for Today`)
                    void load()
                  }
                })
              }}
            />
          )}

          <div className="cal-body">
            {showMonthGrid && (
              <MonthView
                days={days}
                month={view === 'month' ? anchor.month : null}
                today={today}
                weekStart={weekStart}
                contents={contents}
                density={density}
                hideWeekends={hideWeekends}
              />
            )}
            {showTimeGrid && (
              <WeekView
                days={days}
                today={today}
                weekStart={weekStart}
                contents={contents}
                entries={filteredEntries}
                now={now}
                label={view === 'day' ? 'Day' : view === 'custom' ? `${customSpan.count} days` : 'Week'}
                hideWeekends={view === 'day' ? false : hideWeekends}
                use24h={use24h}
                workStartHour={workStartHour}
                workEndHour={workEndHour}
                workingHours={workingHours}
                workingLocations={workingLocations}
                onSetWorkingLocation={handleSetWorkingLocation}
                secondaryTz={secondaryTz}
                tertiaryTz={tertiaryTz}
                onDragCreate={handleDragCreate}
                onSelectDay={view !== 'day' ? day => { setAnchor(day); changeView('day') } : undefined}
              />
            )}
            {view === 'year' && (
              <YearView
                year={anchor.year}
                today={today}
                weekStart={weekStart}
                contents={contents}
                onSelectDay={day => {
                  setAnchor(day)
                  changeView('day')
                }}
              />
            )}
            {view === 'agenda' && <AgendaView days={days} today={today} contents={contents} use24h={use24h} />}
          </div>
        </div>

        {selectedEntries.length > 0 && (
          <div className="cal-bulk-bar" role="region" aria-label="Bulk calendar actions">
            <span className="cal-bulk-count">{selectedEntries.length} selected</span>
            <span className="cal-bulk-divider" aria-hidden="true" />
            <button
              type="button"
              className="cal-bulk-btn"
              onClick={() => { void bulkMarkDone(selectedEntries) }}
            >
              <Check size={13} aria-hidden="true" />
              {selectedEntries.every(e => e.state === 'done') ? 'Mark open' : 'Mark done'}
            </button>
            {selectedEntries.some(e => e.movable) && (
              <button
                type="button"
                className="cal-bulk-btn"
                onClick={() => { void bulkRescheduleToday(selectedEntries) }}
              >
                <CalendarCheck size={13} aria-hidden="true" />
                Move to Today
              </button>
            )}
            <button
              type="button"
              className="cal-bulk-btn cal-bulk-btn--danger"
              onClick={() => { void deleteCalendarItems(selectedEntries) }}
            >
              <Trash2 size={13} aria-hidden="true" />
              Delete
            </button>
            <button
              type="button"
              className="cal-bulk-close"
              aria-label="Clear selection"
              title="Clear selection (Esc)"
              onClick={clearSelection}
            >
              <X size={13} aria-hidden="true" />
            </button>
          </div>
        )}

        {open?.kind === 'quick' && (
          <QuickAdd
            key={`${open.target.day.year}-${open.target.day.month}-${open.target.day.day}-${open.initialTime ?? ''}-${open.initialDuration ?? ''}`}
            at={open.at}
            when={whenText(open.target, open.initialDuration)}
            baseDue={dueForNew(open.target)}
            initialTime={open.initialTime}
            initialDuration={open.initialDuration}
            expandMore={open.expandMore}
            workspaces={personalWorkspaces.length > 0 ? personalWorkspaces : workspaceList}
            pickWorkspace={allWorkspaces}
            defaultWorkspace={defaultCalendarWorkspace}
            calendars={calendars}
            colorLabels={colorLabels}
            speedyConfig={speedyConfig}
            onAdd={input => addFromCalendar(open.target, input)}
            onClose={() => setOpen(null)}
          />
        )}
        {open?.kind === 'details' && (
          <EntryDetails
            entry={open.entry}
            at={open.at}
            calendarName={open.entry.ref.kind === 'event' ? subscriptions.find(s => s.id === (open.entry.ref as { calendarId: string }).calendarId)?.name ?? null : null}
            calendars={calendars}
            colorLabels={colorLabels}
            onClose={() => setOpen(null)}
            onOpenRepeats={open.entry.ref.kind === 'recurrence' ? () => openRepeats(open.entry) : undefined}
            onToggleDone={toggleItemDone}
            onRename={renameCalendarItem}
            onUpdatePriority={updateItemPriority}
            onUpdateDetails={updateItemDetails}
            onDuplicate={duplicateCalendarItem}
            onReschedule={reschedulePreset}
            onOpenSource={openEntrySource}
            onStartFocus={startFocusForEntry}
            onDelete={deleteCalendarItem}
          />
        )}
        {open?.kind === 'menu' && (
          <EntryContextMenu
            entry={open.entry}
            at={open.at}
            onClose={() => setOpen(null)}
            onOpenDetails={() => {
              if (open.entry.ref.kind === 'item') {
                openItemDrawer(open.entry)
              } else {
                setOpen({ kind: 'details', entry: open.entry, at: open.at })
              }
            }}
            onToggleDone={toggleItemDone}
            onReschedule={reschedulePreset}
            onConvertType={convertEntryType}
            onCreateFromEvent={createFromEvent}
            onDuplicate={duplicateCalendarItem}
            onOpenSource={openEntrySource}
            onOpenRepeats={open.entry.ref.kind === 'recurrence' ? () => openRepeats(open.entry) : undefined}
            onDelete={deleteCalendarItem}
          />
        )}
        {open?.kind === 'day' && (
          <DayList
            title={new Date(open.day.year, open.day.month, open.day.day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
            entries={dayEntries(open.day)}
            at={open.at}
            onClose={() => setOpen(null)}
          />
        )}
        {open?.kind === 'show' && (
          <ShowMenu at={open.at} layers={layers} problems={answer.problems} onToggle={toggleLayer} onClose={() => setOpen(null)} />
        )}
        {open?.kind === 'advSearch' && (
          <AdvancedSearchPopover
            at={open.at}
            filter={advSearch}
            calendars={calendars}
            subscriptions={subscriptions}
            labels={colorLabels}
            matchCount={filteredEntries.length}
            onChange={setAdvSearch}
            onClose={() => setOpen(null)}
          />
        )}
        {open?.kind === 'shortcuts' && (
          <Popover at={open.at} label="Calendar keyboard shortcuts" className="cal-shortcuts-popover" onClose={() => setOpen(null)}>
            <div className="cal-shortcuts-head">
              <span className="cal-popover-title">Keyboard shortcuts</span>
              <button type="button" className="cal-loc-close-btn" aria-label="Close shortcuts" onClick={() => setOpen(null)}>
                <X size={13} aria-hidden="true" />
              </button>
            </div>
            <div className="cal-shortcuts-list">
              <div className="cal-shortcut-row"><span>Switch views</span><span className="cal-shortcut-keys"><kbd>D</kbd><kbd>W</kbd><kbd>M</kbd><kbd>Y</kbd><kbd>U</kbd><kbd>A</kbd></span></div>
              <div className="cal-shortcut-row"><span>Jump to Today</span><span className="cal-shortcut-keys"><kbd>T</kbd></span></div>
              <div className="cal-shortcut-row"><span>Previous / Next range</span><span className="cal-shortcut-keys"><kbd>K</kbd><kbd>J</kbd></span></div>
              <div className="cal-shortcut-row"><span>Quick add item</span><span className="cal-shortcut-keys"><kbd>C</kbd></span></div>
              <div className="cal-shortcut-row"><span>Filter calendar</span><span className="cal-shortcut-keys"><kbd>/</kbd></span></div>
              <div className="cal-shortcut-row"><span>Multi-select items</span><span className="cal-shortcut-keys"><kbd>Ctrl</kbd>+<kbd>Click</kbd></span></div>
              <div className="cal-shortcut-row"><span>Nudge selected item</span><span className="cal-shortcut-keys"><kbd>Alt</kbd>+<kbd>Arrows</kbd></span></div>
              <div className="cal-shortcut-row"><span>Delete selected</span><span className="cal-shortcut-keys"><kbd>Del</kbd></span></div>
              <div className="cal-shortcut-row"><span>Clear selection / filters</span><span className="cal-shortcut-keys"><kbd>Esc</kbd></span></div>
            </div>
          </Popover>
        )}
        {open?.kind === 'prefs' && (
          <CalendarPrefsMenu
            at={open.at}
            density={density}
            showCompleted={showCompleted}
            hideWeekends={hideWeekends}
            use24h={use24h}
            weekStartPref={weekStartPref}
            workStartHour={workStartHour}
            workEndHour={workEndHour}
            workingHours={workingHours}
            secondaryTz={secondaryTz}
            tertiaryTz={tertiaryTz}
            customSpan={customSpan}
            speedyConfig={speedyConfig}
            allWorkspaces={allWorkspaces}
            onDensity={d => { setDensity(d); void setStringSetting(DENSITY_SETTING, d) }}
            onShowCompleted={v => { setShowCompleted(v); void setBoolSetting(COMPLETED_SETTING, v) }}
            onHideWeekends={v => { setHideWeekends(v); void setBoolSetting(HIDE_WEEKENDS_SETTING, v) }}
            onUse24h={v => { setUse24h(v); void setBoolSetting(USE_24H_SETTING, v) }}
            onWeekStart={w => { setWeekStartPref(w); void setStringSetting(WEEK_START_SETTING, w) }}
            onWorkHours={(s, e) => {
              setWorkStartHour(s); setWorkEndHour(e)
              const nextSchedule = defaultWorkingHours(s, e)
              setWorkingHours(nextSchedule)
              void setJsonSetting(WORK_START_SETTING, s)
              void setJsonSetting(WORK_END_SETTING, e)
              void setJsonSetting(WORKING_HOURS_SETTING, nextSchedule)
            }}
            onWorkingHoursSchedule={next => {
              setWorkingHours(next)
              void setJsonSetting(WORKING_HOURS_SETTING, next)
            }}
            onSecondaryTz={tz => { setSecondaryTz(tz); void setJsonSetting(SECONDARY_TZ_SETTING, tz) }}
            onTertiaryTz={tz => { setTertiaryTz(tz); void setJsonSetting(TERTIARY_TZ_SETTING, tz) }}
            onCustomSpan={next => {
              const clamped = clampCustomSpan(next)
              setCustomSpan(clamped)
              void setJsonSetting(CUSTOM_SPAN_SETTING, clamped)
            }}
            onSpeedyConfig={next => {
              setSpeedyConfig(next)
              void setJsonSetting(SPEEDY_SETTING, next)
            }}
            onAllWorkspaces={toggleAll}
            onClose={() => setOpen(null)}
          />
        )}
        <Presence show={trashOpen}>
          {trashOpen && (
            <TrashModal
              items={trashedItems}
              onRestore={restoreFromTrash}
              onPurge={purgeFromTrash}
              onEmpty={emptyTrash}
              onClose={() => setTrashOpen(false)}
            />
          )}
        </Presence>
        <Presence show={managing}>
          {managing && (
            <CalendarsModal
              subscriptions={subscriptions}
              workspaces={workspaceList}
              onChanged={() => { void loadSubscriptions(); void load() }}
              onClose={() => setManaging(false)}
            />
          )}
        </Presence>
        <Presence show={activeDrawer?.kind === 'card'}>
          {activeDrawer?.kind === 'card' && (
            <CardDetailModal
              cardId={activeDrawer.id}
              initialCard={activeDrawer.item}
              columns={DEFAULT_COLUMNS}
              onClose={() => { setActiveDrawer(null); void load() }}
              onUpdate={async (id, patch, tagIds) => {
                applyOptimisticItemPatch(id, patch)
                const saved = await itemsApi.updateItem(id, patch, tagIds)
                if (saved) applyOptimisticItemPatch(id, saved)
                void load()
              }}
            />
          )}
        </Presence>
        <Presence show={activeDrawer?.kind === 'task'}>
          {activeDrawer?.kind === 'task' && (
            <TaskDetailDrawer
              taskId={activeDrawer.id}
              initialTask={activeDrawer.item}
              columns={DEFAULT_COLUMNS}
              onClose={() => { setActiveDrawer(null); void load() }}
              onUpdate={async (id, patch, tagIds) => {
                applyOptimisticItemPatch(id, patch)
                const saved = await itemsApi.updateItem(id, patch, tagIds)
                if (saved) applyOptimisticItemPatch(id, saved)
                void load()
              }}
            />
          )}
        </Presence>
      </div>
    </CalendarActionsContext.Provider>
  )
}
