import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import useFocusTrap from './ui/useFocusTrap'
import { Search, SlidersHorizontal, ArrowLeft, ArrowRight, Archive, X, RotateCcw, Trash2, Repeat, ListTodo } from 'lucide-react'
import { useAppStore } from '../store/appStore'
import { useAiEnabled } from '../lib/useAiEnabled'
import type { Item, Tag as TagType } from '../../../shared/types'
import BacklogFilters from './backlog/BacklogFilters'
import BacklogTable, { MIN_COLUMN_WIDTHS } from './backlog/BacklogTable'
import BulkActionsBar from './backlog/BulkActionsBar'
import TaskDetailDrawer from './backlog/TaskDetailDrawer'
import Skeleton from './ui/Skeleton'
import EmptyState from './ui/EmptyState'
import { useFailureReport, useToast } from './ui/Toast'
import { loadBoardConfig } from '../lib/boardConfig'
import StandupTranslatorView from './StandupTranslatorView'
import ConfirmDialog from './ui/ConfirmDialog'
import RecurringPanel from './backlog/RecurringPanel'
import QuickAddTask from './backlog/QuickAddTask'
import {
  BUILT_IN_VIEWS,
  normalizeSavedViews,
  toQueryParams,
  describeView,
  type SavedView
} from '../../../shared/savedViews'
import { getJsonSetting, getStringSetting, setJsonSetting } from '../lib/settings'
import { listTags } from '../data/tags'
import { bulkDeleteItems, bulkUpdateItems, createItem, queryTasks, updateItem } from '../data/items'
import * as appApi from '../data/app'
import { dayEnd, dayStart, formatDueDate } from '../../../shared/dueDate'
import Presence from './ui/Presence'
import { usePresence } from '../lib/presence'

interface WorkflowColumn {
  id: string
  name: string
}

export default function BacklogView() {
  const activeWorkspace = useAppStore(s => s.activeWorkspace)
  const [showRecurring, setShowRecurring] = useState(false)
  const pendingRecurring = useAppStore(s => s.pendingRecurring)
  const setPendingRecurring = useAppStore(s => s.setPendingRecurring)
  // from a repeat on the calendar
  useEffect(() => {
    if (!pendingRecurring) return
    setPendingRecurring(false)
    setShowRecurring(true)
  }, [pendingRecurring, setPendingRecurring])
  const [activeView, setActiveView] = useState<SavedView | null>(null)
  const pendingViewId = useAppStore(s => s.pendingViewId)

  // the newest request wins, and leaving the screen drops one still loading
  const viewRequest = useRef(0)
  useEffect(() => () => { viewRequest.current++ }, [])

  // subscribed, not read once: the palette can apply a view while this screen is open
  useEffect(() => {
    if (!pendingViewId) return
    const wanted = pendingViewId
    const request = ++viewRequest.current
    // clearing it re-runs this effect, so the lookup can't be cancelled by that; it used to be, and no view was ever applied
    useAppStore.getState().setPendingViewId(null)
    ;(async () => {
      const stored = await getStringSetting('saved_views', '').catch(() => '')
      const all = [...BUILT_IN_VIEWS, ...normalizeSavedViews(stored)]
      const found = all.find(v => v.id === wanted) ?? null
      if (request !== viewRequest.current) return
      setActiveView(found)
      setPage(1)
    })()
  }, [pendingViewId])
  const { toast } = useToast()
  /** the one way to add a task: the box stays at the top while the list scrolls, so nothing else needs to lead to it */
  const quickAddRef = useRef<HTMLInputElement>(null)
  const report = useFailureReport()

  const [tasks, setTasks] = useState<Item[]>([])
  const [totalTasks, setTotalTasks] = useState(0)
  const [workflowColumns, setWorkflowColumns] = useState<WorkflowColumn[]>([])
  const [showStandupModal, setShowStandupModal] = useState(false)
  const aiEnabled = useAiEnabled()
  const [allTags, setAllTags] = useState<TagType[]>([])
  const [loading, setLoading] = useState(true)
  const hasLoadedOnceRef = useRef(false)

  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [page, setPage] = useState(1)
  const pageSize = 50

  const [showFilters, setShowFilters] = useState(false)

  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([])
  const [selectedPriorities, setSelectedPriorities] = useState<number[]>([])
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([])
  const [dueStart, setDueStart] = useState('')
  const [dueEnd, setDueEnd] = useState('')
  const [hasRelations, setHasRelations] = useState('all') // 'all' | 'yes' | 'no'
  const [grouping, setGrouping] = useState<'none' | 'status' | 'priority' | 'tag'>('none')

  const [sortBy, setSortBy] = useState('created_at')
  const [sortDesc, setSortDesc] = useState(true)

  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const [columnWidths, setColumnWidths] = useState<Record<string, number>>({
    title: 320,
    status: 130,
    priority: 100,
    tags: 170,
    due_date: 155,
    created_at: 115,
    relations: 110
  })
  const [columnOrder, setColumnOrder] = useState<string[]>([
    'title',
    'status',
    'priority',
    'tags',
    'due_date',
    'relations',
    'created_at'
  ])
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    title: true,
    status: true,
    priority: true,
    tags: true,
    due_date: true,
    relations: true,
    created_at: true
  })

  const activeFilterCount = useMemo(() => {
    return (
      selectedStatuses.length +
      selectedPriorities.length +
      selectedTagIds.length +
      (dueStart ? 1 : 0) +
      (dueEnd ? 1 : 0) +
      (hasRelations !== 'all' ? 1 : 0)
    )
  }, [
    selectedStatuses,
    selectedPriorities,
    selectedTagIds,
    dueStart,
    dueEnd,
    hasRelations
  ])

  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)

  const rightPanelOpen = useAppStore(s => s.rightPanelOpen)

  // task drawer and AI panel are mutually exclusive
  useEffect(() => {
    if (activeTaskId) {
      const store = useAppStore.getState()
      if (store.rightPanelOpen) {
        store.setRightPanelContent(null)
      }
    }
  }, [activeTaskId])

  useEffect(() => {
    if (rightPanelOpen) setActiveTaskId(null)
  }, [rightPanelOpen])

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQuery(searchQuery)
      setPage(1) // back to page 1 on a new query
    }, 200)
    return () => clearTimeout(handler)
  }, [searchQuery])

  const loadWorkflowColumns = useCallback(async () => {
    try {
      // unified board doc; the legacy kanban_columns_* key stopped being written
      const config = await loadBoardConfig(activeWorkspace)
      setWorkflowColumns(config.columns)
    } catch (err) {
      report('load the board columns', err)
    }
  }, [activeWorkspace, report])

  const loadColumnLayout = useCallback(async () => {
    try {
      const key = `backlog_columns_layout_${activeWorkspace}`
      const config = await getJsonSetting<{
        widths?: Record<string, number>
        order?: string[]
        visibility?: Record<string, boolean>
      } | null>(key, null)
      if (config) {
        if (config.widths) {
          setColumnWidths(prev => {
            const merged: Record<string, number> = { ...prev }
            for (const [k, v] of Object.entries(config.widths ?? {})) {
              if (typeof v === 'number' && Number.isFinite(v)) {
                merged[k] = Math.max(MIN_COLUMN_WIDTHS[k] ?? 80, v)
              }
            }
            return merged
          })
        }
        if (config.order) setColumnOrder(config.order)
        if (config.visibility) setVisibleColumns(config.visibility)
      }
    } catch (err) {
      report('load the table layout', err)
    }
  }, [activeWorkspace, report])

  const saveColumnLayout = async (
    widths: typeof columnWidths,
    order: typeof columnOrder,
    visibility: typeof visibleColumns
  ) => {
    try {
      const key = `backlog_columns_layout_${activeWorkspace}`
      await setJsonSetting(
        key,
        ({ widths, order, visibility })
      )
    } catch (err) {
      report('save the table layout', err)
    }
  }

  const loadTags = useCallback(async () => {
    try {
      const tags = await listTags()
      setAllTags(tags)
    } catch (err) {
      report('load the tags', err)
    }
  }, [report])

  const loadTasks = useCallback(async () => {
    if (!hasLoadedOnceRef.current) setLoading(true)
    try {
      const params = activeView
        ? {
            ...toQueryParams(activeView, Date.now()),
            // search still narrows a view without changing it
            ...(debouncedQuery ? { query: debouncedQuery } : {}),
            sortBy,
            sortDesc,
            page,
            pageSize
          }
        : {
            query: debouncedQuery,
            status: selectedStatuses,
            priority: selectedPriorities,
            tagIds: selectedTagIds,
            // whole days here: the old reading made the end the start of its day, in UTC
            dueStart: dayStart(dueStart),
            dueEnd: dayEnd(dueEnd),
            hasRelations:
              hasRelations === 'all' ? null : hasRelations === 'yes',
            sortBy,
            sortDesc,
            page,
            pageSize
          }
      const res = await queryTasks(activeWorkspace, params)
      setTasks(res.items)
      setTotalTasks(res.total)
      hasLoadedOnceRef.current = true
    } catch (err) {
      report('load the tasks', err)
    } finally {
      setLoading(false)
    }
  }, [report,
    activeView,
    activeWorkspace,
    debouncedQuery,
    selectedStatuses,
    selectedPriorities,
    selectedTagIds,
    dueStart,
    dueEnd,
    hasRelations,
    sortBy,
    sortDesc,
    page
  ])

  useEffect(() => {
    hasLoadedOnceRef.current = false
    setSelectedIds([])
    setPage(1)
    loadWorkflowColumns()
    loadColumnLayout()
    loadTags()
  }, [activeWorkspace, loadWorkflowColumns, loadColumnLayout, loadTags])

  useEffect(() => {
    loadTasks()
  }, [loadTasks])

  useEffect(() => {
    const handleItemUpdated = () => {
      loadTasks()
    }
    window.addEventListener('item-updated', handleItemUpdated)
    return () => window.removeEventListener('item-updated', handleItemUpdated)
  }, [loadTasks])

  /** the search and every filter, but not how the list is grouped, which hides nothing */
  const clearSearchAndFilters = () => {
    setSelectedStatuses([])
    setSelectedPriorities([])
    setSelectedTagIds([])
    setDueStart('')
    setDueEnd('')
    setHasRelations('all')
    setSearchQuery('')
    setPage(1)
  }

  const handleResetFilters = () => {
    clearSearchAndFilters()
    setGrouping('none')
  }

  /** from an empty list: everything back, the saved view included */
  const showAllTasks = () => {
    setActiveView(null)
    clearSearchAndFilters()
  }

  /** an empty list then means nothing matched, not that there's nothing to show; a saved view narrows it on its own */
  const narrowed = activeView !== null
    || debouncedQuery.trim() !== ''
    || selectedStatuses.length > 0
    || selectedPriorities.length > 0
    || selectedTagIds.length > 0
    || dueStart !== ''
    || dueEnd !== ''
    || hasRelations !== 'all'

  const handleUpdateField = async (id: string, patch: Partial<Item>, tagIds?: string[]) => {
    try {
      await updateItem(id, patch, tagIds)
      await loadTasks()
    } catch (err) {
      report('save the change', err)
    }
  }

  const selectedItems = useMemo(() => {
    return tasks.filter(t => selectedIds.includes(t.id))
  }, [tasks, selectedIds])

  const handleBulkUpdateStatus = async (status: string) => {
    try {
      await bulkUpdateItems({
        ids: selectedIds,
        patch: { status }
      })
      toast(`Updated status of ${selectedIds.length} tasks`)
      setSelectedIds([])
      await loadTasks()
    } catch (err) {
      report('change the status', err)
    }
  }

  const handleBulkUpdatePriority = async (priority: number) => {
    try {
      await bulkUpdateItems({
        ids: selectedIds,
        patch: { priority: priority as Item['priority'] }
      })
      toast(`Updated priority of ${selectedIds.length} tasks`)
      setSelectedIds([])
      await loadTasks()
    } catch (err) {
      report('change the priority', err)
    }
  }

  const handleBulkAddTag = async (tagId: string) => {
    try {
      await Promise.all(
        selectedItems.map(item => {
          const existingTags = item.tags?.map(t => t.id) || []
          if (existingTags.includes(tagId)) return Promise.resolve()
          return updateItem(item.id, {}, [
            ...existingTags,
            tagId
          ])
        })
      )
      toast(`Added tag to ${selectedItems.length} tasks`)
      setSelectedIds([])
      await loadTasks()
    } catch (err) {
      report('add the tag', err)
    }
  }

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

  // archive browser, since the toast Undo only lasts seconds
  const [showArchive, setShowArchive] = useState(false)
  const archiveRef = useFocusTrap(showArchive)
  // kept a moment after closing, so the panel slides out rather than vanishing
  const archivePanel = usePresence(showArchive)
  const [archivedTasks, setArchivedTasks] = useState<Item[]>([])
  const [archiveLoading, setArchiveLoading] = useState(false)
  const [deleteArchivedId, setDeleteArchivedId] = useState<string | null>(null)

  const loadArchivedTasks = useCallback(async () => {
    setArchiveLoading(true)
    try {
      const res = await queryTasks(activeWorkspace, {
        archivedOnly: true,
        sortBy: 'created_at',
        sortDesc: true,
        page: 1,
        pageSize: 200
      })
      setArchivedTasks(res.items)
    } catch (err) {
      report('load the archive', err)
    } finally {
      setArchiveLoading(false)
    }
  }, [activeWorkspace, report])

  useEffect(() => {
    if (showArchive) loadArchivedTasks()
  }, [showArchive, loadArchivedTasks])

  const handleRestoreArchivedTask = async (id: string) => {
    try {
      const restoredStatus = workflowColumns[0]?.id || 'open'
      await updateItem(id, { status: restoredStatus })
      setArchivedTasks(prev => prev.filter(t => t.id !== id))
      toast('Task restored to ' + (workflowColumns[0]?.name || 'Backlog'))
      await loadTasks()
    } catch (err) {
      report('restore the task', err)
    }
  }

  const handlePermanentlyDeleteArchivedTask = async (id: string) => {
    try {
      await bulkDeleteItems([id])
      setArchivedTasks(prev => prev.filter(t => t.id !== id))
      setDeleteArchivedId(null)
      toast('Task permanently deleted')
    } catch (err) {
      report('delete the task', err)
    }
  }

  const performBulkDelete = async () => {
    setShowDeleteConfirm(false)
    try {
      const originalStatuses = selectedItems.map(item => ({
        id: item.id,
        status: item.status
      }))
      const deletedIds = [...selectedIds]
      const deletedItems = [...selectedItems]

      // soft delete via 'archived'
      await bulkUpdateItems({
        ids: deletedIds,
        patch: { status: 'archived' }
      })

      setSelectedIds([])
      await loadTasks()

      toast(`Deleted ${deletedItems.length} tasks.`, {
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              await Promise.all(
                originalStatuses.map(os =>
                  updateItem(os.id, { status: os.status })
                )
              )
              await loadTasks()
              toast('Tasks restored')
            } catch (err) {
              report('bring the tasks back', err)
            }
          }
        }
      })
    } catch (err) {
      report('delete the tasks', err)
    }
  }

  const handleExportMarkdown = async () => {
    let content = `# Checkpoint Backlog Export - ${new Date().toLocaleDateString()}\n\n`
    selectedItems.forEach(item => {
      const isDone = item.status.toLowerCase() === 'done'
      const statusLabel =
        workflowColumns.find(c => c.id === item.status)?.name || item.status
      
      const priorityLabel =
        item.priority === 3
          ? 'High'
          : item.priority === 2
          ? 'Medium'
          : item.priority === 1
          ? 'Low'
          : 'None'
      
      let est = ''
      try {
        const meta = JSON.parse(item.metadata || '{}')
        if (meta.estimate !== undefined) {
          est = ` (Estimate: ${meta.estimate}h)`
        }
      } catch {}

      content += `- [${isDone ? 'x' : ' '}] ${item.title}${est}\n`
      content += `  - Status: ${statusLabel}\n`
      content += `  - Priority: ${priorityLabel}\n`
      if (item.due_at) {
        content += `  - Due Date: ${formatDueDate(item.due_at)}\n`
      }
      if (item.tags && item.tags.length > 0) {
        content += `  - Tags: ${item.tags.map(t => t.name).join(', ')}\n`
      }
      if (item.body.trim()) {
        const indentedBody = item.body
          .split('\n')
          .map(line => '    ' + line)
          .join('\n')
        content += `\n${indentedBody}\n\n`
      } else {
        content += `\n`
      }
    })

    const success = await appApi.saveFile('backlog-export.md', content)
    if (success) {
      toast(`Exported ${selectedItems.length} tasks to markdown file`)
      setSelectedIds([])
    } else {
      toast('Export failed: file could not be saved', { type: 'error' })
    }
  }

  /** from the title typed in the box; nothing is saved until there is one */
  const handleCreateTask = async (title: string, dueAt: number | null): Promise<boolean> => {
    try {
      await createItem({
        type: 'task',
        context: activeWorkspace,
        title,
        body: '',
        status: workflowColumns[0]?.id || 'open',
        priority: 0,
        position: Date.now(),
        due_at: dueAt,
        metadata: '{}'
      })
      await loadTasks()
      return true
    } catch (err) {
      report('add the task', err)
      return false
    }
  }

  /** New task from the palette lands in the box, ready to type */
  const pendingCreate = useAppStore(s => s.pendingCreate)
  const setPendingCreate = useAppStore(s => s.setPendingCreate)
  useEffect(() => {
    if (pendingCreate !== 'task') return
    setPendingCreate(null)
    quickAddRef.current?.focus()
  }, [pendingCreate, setPendingCreate])

  const handleColumnWidthChange = (updates: Record<string, number>) => {
    const nextWidths = { ...columnWidths, ...updates }
    setColumnWidths(nextWidths)
    saveColumnLayout(nextWidths, columnOrder, visibleColumns)
  }

  const handleColumnOrderChange = (nextOrder: string[]) => {
    setColumnOrder(nextOrder)
    saveColumnLayout(columnWidths, nextOrder, visibleColumns)
  }

  const handleColumnVisibilityToggle = (colKey: string) => {
    const nextVisibility = { ...visibleColumns, [colKey]: !visibleColumns[colKey] }
    setVisibleColumns(nextVisibility)
    saveColumnLayout(columnWidths, columnOrder, nextVisibility)
  }

  const handleSortChange = (field: string) => {
    const nextDesc = sortBy === field ? !sortDesc : true
    setSortBy(field)
    setSortDesc(nextDesc)
    setPage(1)

    // reorder immediately when every task fits on the current page so sort feels instant
    if (totalTasks <= pageSize) {
      const dir = nextDesc ? -1 : 1
      setTasks(prev => {
        const next = [...prev]
        next.sort((a, b) => {
          switch (field) {
            case 'title':
              return a.title.localeCompare(b.title) * dir
            case 'status':
              return a.status.localeCompare(b.status) * dir
            case 'priority':
              return (a.priority - b.priority) * dir
            case 'due_date': {
              const av = a.due_at ?? (nextDesc ? -Infinity : Infinity)
              const bv = b.due_at ?? (nextDesc ? -Infinity : Infinity)
              return (av - bv) * dir
            }
            case 'relations': {
              const ar = (a as Item & { relations_count?: number }).relations_count ?? 0
              const br = (b as Item & { relations_count?: number }).relations_count ?? 0
              return (ar - br) * dir
            }
            default:
              return (a.created_at - b.created_at) * dir
          }
        })
        return next
      })
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalTasks / pageSize))

  return (
    <div
      style={{
        padding: 'var(--space-5) var(--space-6) var(--space-4)',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        boxSizing: 'border-box',
        gap: 0
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 'var(--space-3)',
          marginBottom: 'var(--space-4)',
          flexShrink: 0
        }}
      >
        <div className="row" style={{ gap: 'var(--space-3)', flexWrap: 'wrap' }}>
          <h1
            style={{
              fontSize: 'var(--text-xl)',
              fontWeight: 'var(--weight-semibold)',
              letterSpacing: 'var(--tracking-tight)',
              margin: 0,
              color: 'var(--color-text-base)'
            }}
          >
            Backlog Registry
          </h1>
          <div
            role="status"
            aria-atomic="true"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              background: 'var(--color-surface-2)',
              border: '1px solid var(--color-surface-offset)',
              borderRadius: 'var(--radius-full)',
              padding: '2px 10px',
              fontSize: 'var(--text-2xs)',
              fontWeight: 'var(--weight-semibold)',
              color: 'var(--color-text-muted)',
              letterSpacing: '0.04em',
              fontVariantNumeric: 'tabular-nums'
            }}
          >
            {totalTasks} task{totalTasks !== 1 ? 's' : ''}
          </div>
        </div>

        <div className="row">
          {aiEnabled && (
            <button
              type="button"
              onClick={() => setShowStandupModal(true)}
              className="btn-secondary"
              style={{ height: '32px', padding: '0 var(--space-3)' }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--color-secondary)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/>
              </svg>
              AI Standup
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowArchive(true)}
            title="View archived tasks"
            className="btn-secondary"
            style={{ height: '32px', padding: '0 var(--space-3)' }}
          >
            <Archive size={13} />
            Archive
          </button>
        </div>
      </div>

      <QuickAddTask ref={quickAddRef} onAdd={handleCreateTask} />

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-2)',
          marginBottom: showFilters ? 'var(--space-3)' : 'var(--space-4)',
          flexShrink: 0,
          background: 'var(--color-surface-1)',
          border: '1px solid var(--color-surface-offset)',
          borderRadius: 'var(--radius-lg)',
          padding: 'var(--space-2) var(--space-3)'
        }}
      >
        <div
          style={{
            position: 'relative',
            flex: 1
          }}
        >
          <Search
            size={13}
            style={{
              position: 'absolute',
              left: 'var(--space-2)',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--color-text-faint)'
            }}
          />
          <input
            type="text"
            placeholder="Search tasks…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={{
              width: '100%',
              background: 'transparent',
              border: 'none',
              color: 'var(--color-text-base)',
              padding: 'var(--space-1) var(--space-2) var(--space-1) 28px',
              fontSize: 'var(--text-sm)',
              outline: 'none',
              boxSizing: 'border-box'
            }}
          />
        </div>

        <div style={{ width: '1px', height: '18px', background: 'var(--color-surface-offset)', flexShrink: 0 }} />

        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexShrink: 0 }}>
          <span style={{ fontSize: 'var(--text-2xs)', fontWeight: 'var(--weight-semibold)', color: 'var(--color-text-faint)', textTransform: 'uppercase', letterSpacing: '0.08em', whiteSpace: 'nowrap' }}>
            Group
          </span>
          <select
            value={grouping}
            onChange={e => setGrouping(e.target.value as 'none' | 'status' | 'priority' | 'tag')}
            style={{
              background: 'var(--color-surface-2)',
              border: '1px solid var(--color-surface-offset)',
              color: 'var(--color-text-base)',
              borderRadius: 'var(--radius-sm)',
              padding: '3px var(--space-2)',
              fontSize: 'var(--text-xs)',
              cursor: 'pointer'
            }}
          >
            <option value="none">None</option>
            <option value="status">Status</option>
            <option value="priority">Priority</option>
            <option value="tag">Tag</option>
          </select>
        </div>

        <div style={{ width: '1px', height: '18px', background: 'var(--color-surface-offset)', flexShrink: 0 }} />

        <button
          onClick={() => setShowFilters(!showFilters)}
          className={showFilters ? 'text-base' : 'text-muted hover-text-base'}
          style={{
            background: showFilters ? 'var(--color-surface-offset)' : 'transparent',
            border: '1px solid var(--color-surface-offset)',
            borderRadius: 'var(--radius-md)',
            padding: '6px 12px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            flexShrink: 0,
            transition: 'all 120ms ease'
          }}
        >
          <SlidersHorizontal size={12} />
          <span>Filters</span>
          {activeFilterCount > 0 && (
            <span
              style={{
                background: 'var(--color-secondary)',
                color: 'var(--color-text-inverted)',
                borderRadius: 'var(--radius-full)',
                fontSize: 'var(--text-2xs)',
                fontWeight: 'bold',
                minWidth: '16px',
                height: '16px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '0 4px',
                boxSizing: 'border-box'
              }}
            >
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {showFilters && (
        <div className="no-shrink">
          <BacklogFilters
            columns={workflowColumns}
            allTags={allTags}
            selectedStatuses={selectedStatuses}
            setSelectedStatuses={setSelectedStatuses}
            selectedPriorities={selectedPriorities}
            setSelectedPriorities={setSelectedPriorities}
            selectedTagIds={selectedTagIds}
            setSelectedTagIds={setSelectedTagIds}
            dueStart={dueStart}
            setDueStart={setDueStart}
            dueEnd={dueEnd}
            setDueEnd={setDueEnd}
            hasRelations={hasRelations}
            setHasRelations={setHasRelations}
            onReset={handleResetFilters}
          />
        </div>
      )}

      {activeView && (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 'var(--space-2)',
          padding: 'var(--space-2) var(--space-3)', marginBottom: 'var(--space-3)',
          background: 'var(--color-secondary-muted)',
          border: '1px solid var(--color-secondary)',
          borderRadius: 'var(--radius-md)', flexShrink: 0
        }}>
          <span style={{ fontSize: 'var(--text-xs)', fontWeight: 'var(--weight-semibold)', color: 'var(--color-secondary)' }}>
            {activeView.name}
          </span>
          <span style={{ flex: 1, fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
            {describeView(activeView)}
          </span>
          <button
            className="btn-secondary"
            onClick={() => { setActiveView(null); setPage(1) }}
            aria-label="Clear the active view"
            title="Clear view"
          >
            <X size={12} />
          </button>
        </div>
      )}

      <div style={{ flexShrink: 0, marginBottom: showRecurring ? 'var(--space-3)' : 0 }}>
        <button
          onClick={() => setShowRecurring(v => !v)}
          aria-expanded={showRecurring}
          style={{
            display: 'flex', alignItems: 'center', gap: 'var(--space-2)',
            background: 'none', border: 'none', cursor: 'pointer',
            padding: 'var(--space-1) 0', marginBottom: 'var(--space-1)',
            fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)'
          }}
        >
          <Repeat size={13} />
          Repeating tasks
        </button>
        {showRecurring && (
          <RecurringPanel context={activeWorkspace} onChanged={loadTasks} />
        )}
      </div>

      <div style={{ flex: 1, overflow: 'hidden', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {loading ? (
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            background: 'var(--color-surface-1)',
            border: '1px solid var(--color-surface-offset)',
            borderRadius: 'var(--radius-lg)',
            height: '100%',
            overflow: 'hidden',
            boxSizing: 'border-box'
          }}>
            <div style={{
              display: 'flex',
              height: '36px',
              alignItems: 'center',
              background: 'var(--color-surface-2)',
              borderBottom: '1px solid var(--color-surface-offset)',
              paddingLeft: 'var(--space-4)',
              fontWeight: 'var(--weight-semibold)',
              fontSize: 'var(--text-xs)',
              color: 'var(--color-text-muted)',
              flexShrink: 0
            }}>
              <div style={{ width: '30px', display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
                <Skeleton width={16} height={16} borderRadius="3px" />
              </div>
              {columnOrder.filter(k => visibleColumns[k]).map(colKey => {
                const width = columnWidths[colKey] ?? 100
                const label = colKey.charAt(0).toUpperCase() + colKey.slice(1).replace('_', ' ')
                return (
                  <div key={colKey} style={{ ...(colKey === 'title' ? { flex: '1 1 0', minWidth: width } : { width, flexShrink: 0 }), padding: '0 var(--space-3)', boxSizing: 'border-box' }}>
                    {label}
                  </div>
                )
              })}
            </div>

            <div style={{ flex: 1, overflow: 'hidden', padding: '0 var(--space-4)' }}>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(i => (
                <div key={i} style={{
                  display: 'flex',
                  height: '40px',
                  alignItems: 'center',
                  borderBottom: '1px solid var(--color-surface-offset)'
                }}>
                  <div style={{ width: '30px', display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
                    <Skeleton width={16} height={16} borderRadius="3px" />
                  </div>
                  {columnOrder.filter(k => visibleColumns[k]).map(colKey => {
                    const width = columnWidths[colKey] ?? 100
                    const skeletonW = colKey === 'title' ? `${Math.max(40, 80 - (i % 3) * 15)}%` : '60%'
                    return (
                      <div key={colKey} style={{ ...(colKey === 'title' ? { flex: '1 1 0', minWidth: width } : { width, flexShrink: 0 }), padding: '0 var(--space-3)', boxSizing: 'border-box' }}>
                        <Skeleton width={skeletonW} height={14} />
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        ) : tasks.length === 0 && narrowed ? (
          <EmptyState
            icon={<Search size={48} />}
            title={activeView ? `Nothing in ${activeView.name}` : 'Nothing matches'}
            description={activeView ? 'No task fits this view right now.' : 'No task fits this search and these filters.'}
            actionLabel={activeView ? 'Show all tasks' : 'Clear search and filters'}
            onActionClick={showAllTasks}
          />
        ) : tasks.length === 0 ? (
          // the box above is how to add one, so this points there rather than offering a button that only focuses it
          <EmptyState
            icon={<ListTodo size={48} />}
            title="No tasks yet"
            description="Type one in the box above. A date like “fri 3pm” sets when it’s due."
          />
        ) : (
          <BacklogTable
            items={tasks}
            columns={workflowColumns}
            allTags={allTags}
            selectedIds={selectedIds}
            setSelectedIds={setSelectedIds}
            visibleColumns={visibleColumns}
            columnWidths={columnWidths}
            columnOrder={columnOrder}
            grouping={grouping}
            sortBy={sortBy}
            sortDesc={sortDesc}
            onSortChange={handleSortChange}
            onColumnWidthChange={handleColumnWidthChange}
            onColumnOrderChange={handleColumnOrderChange}
            onColumnVisibilityToggle={handleColumnVisibilityToggle}
            onRowDoubleClick={id => setActiveTaskId(id)}
            onUpdateField={handleUpdateField}
          />
        )}
      </div>

      {/* nothing to count or page through when the list is empty; the message above says why */}
      {totalTasks > 0 && (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginTop: 'var(--space-4)',
          flexShrink: 0,
          borderTop: '1px solid var(--color-surface-offset)',
          paddingTop: 'var(--space-3)'
        }}
      >
        <span className="text-hint">
          {`Showing ${Math.min(totalTasks, (page - 1) * pageSize + 1)}–${Math.min(totalTasks, page * pageSize)} of ${totalTasks} tasks`}
        </span>

        {totalPages > 1 && (
          <div
            className="row-lg"
          >
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              style={{
                background: 'var(--color-surface-2)',
                border: '1px solid var(--color-surface-offset)',
                color: page === 1 ? 'var(--color-text-faint)' : 'var(--color-text-base)',
                borderRadius: 'var(--radius-md)',
                padding: 'var(--space-1-5) var(--space-3)',
                fontSize: 'var(--text-xs)',
                cursor: page === 1 ? 'default' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              <ArrowLeft size={12} /> Previous
            </button>

            <span className="text-hint">
              Page {page} of {totalPages}
            </span>

            <button
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              style={{
                background: 'var(--color-surface-2)',
                border: '1px solid var(--color-surface-offset)',
                color: page === totalPages ? 'var(--color-text-faint)' : 'var(--color-text-base)',
                borderRadius: 'var(--radius-md)',
                padding: 'var(--space-1-5) var(--space-3)',
                fontSize: 'var(--text-xs)',
                cursor: page === totalPages ? 'default' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px'
              }}
            >
              Next <ArrowRight size={12} />
            </button>
          </div>
        )}
      </div>
      )}

      <Presence show={!!activeTaskId}>
      {activeTaskId && (
        <TaskDetailDrawer
          taskId={activeTaskId}
          columns={workflowColumns}
          onClose={() => {
            setActiveTaskId(null)
            loadTasks()
          }}
          onUpdate={handleUpdateField}
        />
      )}
      </Presence>

      <BulkActionsBar
        selectedItems={selectedItems}
        columns={workflowColumns}
        allTags={allTags}
        onClearSelection={() => setSelectedIds([])}
        onBulkUpdateStatus={handleBulkUpdateStatus}
        onBulkUpdatePriority={handleBulkUpdatePriority}
        onBulkAddTag={handleBulkAddTag}
        onBulkDelete={() => setShowDeleteConfirm(true)}
        onExportMarkdown={handleExportMarkdown}
      />

      <StandupTranslatorView
        isOpen={showStandupModal}
        onClose={() => setShowStandupModal(false)}
      />
      <ConfirmDialog
        isOpen={showDeleteConfirm}
        title="Confirm Bulk Deletion"
        message={`Are you sure you want to delete ${selectedItems.length} selected tasks?`}
        confirmText="Delete Tasks"
        isDestructive
        onConfirm={performBulkDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      {/* archived tasks panel */}
      {archivePanel.mounted && (
        <div
          className="motion-backdrop"
          data-state={archivePanel.state}
          style={{
            position: 'fixed',
            top: '32px',
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(0,0,0,0.5)',
            zIndex: 1100,
            display: 'flex',
            justifyContent: 'flex-end',
            backdropFilter: 'blur(2px)'
          }}
          onClick={() => setShowArchive(false)}
        >
          <div
            className="motion-drawer"
            data-state={archivePanel.state}
            style={{
              width: '420px',
              maxWidth: '100vw',
              height: '100%',
              background: 'var(--color-surface-1)',
              borderLeft: '1px solid var(--color-surface-offset)',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: 'var(--shadow-xl)'
            }}
            onClick={e => e.stopPropagation()}
            ref={archiveRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="archive-panel-title"
          >
            <div style={{
              height: '56px',
              padding: '0 var(--space-5)',
              borderBottom: '1px solid var(--color-surface-offset)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexShrink: 0
            }}>
              <span
                id="archive-panel-title"
                style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-bold)', color: 'var(--color-text-base)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}
              >
                <Archive size={15} /> Archived Tasks
              </span>
              <button
                onClick={() => setShowArchive(false)}
                className="text-muted hover-text-base"
                style={{ background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', padding: '4px' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {archiveLoading ? (
                <div className="col">
                  {[1, 2, 3].map(i => (
                    <Skeleton key={i} width="100%" height={52} borderRadius="var(--radius-md)" />
                  ))}
                </div>
              ) : archivedTasks.length === 0 ? (
                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 'var(--space-2)',
                  padding: 'var(--space-8) var(--space-4)',
                  textAlign: 'center'
                }}>
                  <Archive size={28} className="text-faint" />
                  <span className="text-hint-faint">
                    No archived tasks. Deleted tasks show up here so you can restore them later.
                  </span>
                </div>
              ) : (
                archivedTasks.map(task => (
                  <div
                    key={task.id}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      background: 'var(--color-surface-2)',
                      border: '1px solid var(--color-surface-offset)',
                      borderRadius: 'var(--radius-md)',
                      padding: 'var(--space-3)'
                    }}
                  >
                    <span className="text-label-xs-semibold">
                      {task.title || 'Untitled Task'}
                    </span>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 'var(--space-3)' }}>
                      <button
                        onClick={() => handleRestoreArchivedTask(task.id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--color-secondary)',
                          fontSize: 'var(--text-xs)',
                          fontWeight: 'var(--weight-semibold)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        <RotateCcw size={11} /> Restore
                      </button>
                      <button
                        onClick={() => setDeleteArchivedId(task.id)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--color-error)',
                          fontSize: 'var(--text-xs)',
                          fontWeight: 'var(--weight-semibold)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px'
                        }}
                      >
                        <Trash2 size={11} /> Delete
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* permanent delete of one archived task */}
      <ConfirmDialog
        isOpen={!!deleteArchivedId}
        title="Delete Permanently"
        message="This task will be permanently deleted and cannot be restored. Are you sure?"
        confirmText="Delete Permanently"
        isDestructive
        onConfirm={() => deleteArchivedId && handlePermanentlyDeleteArchivedTask(deleteArchivedId)}
        onCancel={() => setDeleteArchivedId(null)}
      />
    </div>
  )
}
