import React, { useState, useRef, useEffect, useMemo } from 'react'
import { ChevronLeft, ChevronRight, ChevronDown, ChevronUp, Eye } from 'lucide-react'
import type { Item, Tag as TagType } from '../../../../shared/types'
import BacklogRow from './BacklogRow'
import { useAppStore } from '../../store/appStore'
import { PRIORITY_LABELS_LONG as PRIORITY_LABELS, PRIORITY_LEVELS } from '../../lib/priority'

interface BacklogTableProps {
  items: Item[]
  columns: Array<{ id: string; name: string }>
  allTags: TagType[]
  selectedIds: string[]
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  visibleColumns: Record<string, boolean>
  columnWidths: Record<string, number>
  columnOrder: string[]
  grouping: 'none' | 'status' | 'priority' | 'tag'
  sortBy: string
  sortDesc: boolean
  onSortChange: (field: string) => void
  onColumnWidthChange: (updates: Record<string, number>) => void
  onColumnOrderChange: (newOrder: string[]) => void
  onColumnVisibilityToggle: (colKey: string) => void
  onRowDoubleClick: (id: string) => void
  onUpdateField: (id: string, patch: Partial<Item>) => Promise<void>
}

type DisplayRow =
  | { type: 'header'; key: string; label: string; count: number; doneCount: number }
  | { type: 'row'; key: string; item: Item }

export const MIN_COLUMN_WIDTHS: Record<string, number> = {
  title: 220,
  status: 110,
  priority: 90,
  tags: 120,
  due_date: 148,
  created_at: 96,
  relations: 96
}

const isItemDone = (item: Item) => item.status.toLowerCase() === 'done'

export default function BacklogTable({
  items,
  columns,
  allTags,
  selectedIds,
  setSelectedIds,
  visibleColumns,
  columnWidths,
  columnOrder,
  grouping,
  sortBy,
  sortDesc,
  onSortChange,
  onColumnWidthChange,
  onColumnOrderChange,
  onColumnVisibilityToggle,
  onRowDoubleClick,
  onUpdateField
}: BacklogTableProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [scrollTop, setScrollTop] = useState(0)
  const [containerHeight, setContainerHeight] = useState(500)
  const activeWorkspace = useAppStore(s => s.activeWorkspace)
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem(`checkpoint_backlog_collapsed_${activeWorkspace}`)
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })
  const [showVisibilityMenu, setShowVisibilityMenu] = useState(false)
  const [dragWidths, setDragWidths] = useState<Record<string, number> | null>(null)
  const [resizingCol, setResizingCol] = useState<string | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const handleScroll = () => {
      setScrollTop(container.scrollTop)
    }

    container.addEventListener('scroll', handleScroll, { passive: true })

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setContainerHeight(entry.contentRect.height)
      }
    })
    resizeObserver.observe(container)

    setContainerHeight(container.getBoundingClientRect().height || 500)

    return () => {
      container.removeEventListener('scroll', handleScroll)
      resizeObserver.disconnect()
    }
  }, [])

  const handleShiftLeft = (colKey: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const index = columnOrder.indexOf(colKey)
    if (index <= 0) return
    const newOrder = [...columnOrder]
    newOrder[index] = columnOrder[index - 1]
    newOrder[index - 1] = colKey
    onColumnOrderChange(newOrder)
  }

  const handleShiftRight = (colKey: string, e: React.MouseEvent) => {
    e.stopPropagation()
    const index = columnOrder.indexOf(colKey)
    if (index < 0 || index >= columnOrder.length - 1) return
    const newOrder = [...columnOrder]
    newOrder[index] = columnOrder[index + 1]
    newOrder[index + 1] = colKey
    onColumnOrderChange(newOrder)
  }

  const liveWidths = dragWidths ?? columnWidths
  const visibleOrder = useMemo(() => columnOrder.filter(k => visibleColumns[k]), [columnOrder, visibleColumns])
  const gridTemplateColumns = useMemo(() => {
    const cols = visibleOrder.map(colKey => {
      const w = Math.max(MIN_COLUMN_WIDTHS[colKey] ?? 80, Math.round(liveWidths[colKey] ?? 120))
      return colKey === 'title' ? `minmax(${w}px, 1fr)` : `${w}px`
    })
    return `40px ${cols.join(' ')} 36px`
  }, [visibleOrder, liveWidths])

  const handleResizeStart = (colKey: string, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const baseWidths: Record<string, number> = {}
    for (const k of columnOrder) {
      baseWidths[k] = Math.max(MIN_COLUMN_WIDTHS[k] ?? 80, columnWidths[k] ?? 120)
    }

    const visIdx = visibleOrder.indexOf(colKey)
    const nextCol = visIdx >= 0 && visIdx < visibleOrder.length - 1 ? visibleOrder[visIdx + 1] : null
    const headerCell = (e.currentTarget as HTMLElement).parentElement
    const measuredWidth = headerCell ? Math.round(headerCell.getBoundingClientRect().width) : baseWidths[colKey]
    const titleIsStretched = (() => {
      const rowEl = headerCell?.parentElement
      if (!rowEl) return false
      const titleIdx = visibleOrder.indexOf('title')
      if (titleIdx < 0) return false
      const titleEl = rowEl.children[titleIdx + 1] as HTMLElement | undefined
      return Boolean(titleEl && titleEl.getBoundingClientRect().width > baseWidths.title + 2)
    })()

    let latestUpdates: Record<string, number> = {}
    setDragWidths(baseWidths)
    setResizingCol(colKey)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX
      const minCurr = MIN_COLUMN_WIDTHS[colKey] ?? 80

      // trade width directly between the two columns flanking the divider so the border follows the pointer 1:1
      if (titleIsStretched && nextCol) {
        const minNext = MIN_COLUMN_WIDTHS[nextCol] ?? 80
        if (colKey === 'title') {
          const maxGrowLeft = Math.max(0, measuredWidth - minCurr)
          const clampedDelta = Math.max(-maxGrowLeft, Math.min(baseWidths[nextCol] - minNext, deltaX))
          const nextW = Math.round(baseWidths[nextCol] - clampedDelta)
          latestUpdates = { [nextCol]: nextW }
          setDragWidths({ ...baseWidths, ...latestUpdates })
          return
        }
        if (nextCol === 'title') {
          const nextW = Math.max(minCurr, Math.round(baseWidths[colKey] + deltaX))
          latestUpdates = { [colKey]: nextW }
          setDragWidths({ ...baseWidths, ...latestUpdates })
          return
        }
        const maxShrinkCurr = baseWidths[colKey] - minCurr
        const maxShrinkNext = baseWidths[nextCol] - minNext
        const clampedDelta = Math.max(-maxShrinkCurr, Math.min(maxShrinkNext, deltaX))
        const currW = Math.round(baseWidths[colKey] + clampedDelta)
        const nextW = Math.round(baseWidths[nextCol] - clampedDelta)
        latestUpdates = { [colKey]: currW, [nextCol]: nextW }
        setDragWidths({ ...baseWidths, ...latestUpdates })
        return
      }

      const startW = colKey === 'title' ? Math.max(minCurr, measuredWidth) : baseWidths[colKey]
      const nextW = Math.max(minCurr, Math.round(startW + deltaX))
      latestUpdates = { [colKey]: nextW }
      setDragWidths({ ...baseWidths, ...latestUpdates })
    }

    const handleMouseUp = () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      setDragWidths(null)
      setResizingCol(null)
      if (Object.keys(latestUpdates).length > 0) {
        onColumnWidthChange(latestUpdates)
      }
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
  }

  // grouped and flattened for virtualization
  const flatRows = useMemo<DisplayRow[]>(() => {
    if (grouping === 'none') {
      return items.map((item) => ({ type: 'row' as const, key: item.id, item }))
    }

    const rowsList: DisplayRow[] = []

    if (grouping === 'status') {
      const buckets: Record<string, Item[]> = {}
      columns.forEach((col) => {
        buckets[col.id] = []
      })
      buckets['unassigned'] = []

      items.forEach((item) => {
        if (buckets[item.status] !== undefined) {
          buckets[item.status].push(item)
        } else {
          buckets['unassigned'].push(item)
        }
      })

      columns.forEach((col) => {
        const list = buckets[col.id]
        if (list.length === 0) return
        const isCollapsed = !!collapsedGroups[col.id]
        rowsList.push({
          type: 'header',
          key: col.id,
          label: col.name,
          count: list.length,
          doneCount: list.filter(isItemDone).length
        })
        if (!isCollapsed) {
          list.forEach((item) => {
            rowsList.push({ type: 'row', key: item.id, item })
          })
        }
      })

      const unassigned = buckets['unassigned']
      if (unassigned.length > 0) {
        const isCollapsed = !!collapsedGroups['unassigned']
        rowsList.push({
          type: 'header',
          key: 'unassigned',
          label: 'Unassigned',
          count: unassigned.length,
          doneCount: unassigned.filter(isItemDone).length
        })
        if (!isCollapsed) {
          unassigned.forEach((item) => {
            rowsList.push({ type: 'row', key: item.id, item })
          })
        }
      }
    } else if (grouping === 'priority') {
      const priorityBuckets: Record<number, Item[]> = { 3: [], 2: [], 1: [], 0: [] }
      items.forEach((item) => {
        const p = item.priority ?? 0
        if (priorityBuckets[p] !== undefined) {
          priorityBuckets[p].push(item)
        } else {
          priorityBuckets[0].push(item)
        }
      })

      ;[...PRIORITY_LEVELS].forEach((p) => {
        const list = priorityBuckets[p]
        if (list.length === 0) return
        const key = `priority-${p}`
        const isCollapsed = !!collapsedGroups[key]
        rowsList.push({
          type: 'header',
          key,
          label: PRIORITY_LABELS[p],
          count: list.length,
          doneCount: list.filter(isItemDone).length
        })
        if (!isCollapsed) {
          list.forEach((item) => {
            rowsList.push({ type: 'row', key: item.id, item })
          })
        }
      })
    } else if (grouping === 'tag') {
      const tagBuckets: Record<string, Item[]> = {}
      const noTagsList: Item[] = []

      allTags.forEach((t) => {
        tagBuckets[t.id] = []
      })

      items.forEach((item) => {
        if (item.tags && item.tags.length > 0) {
          item.tags.forEach((t) => {
            if (tagBuckets[t.id]) {
              tagBuckets[t.id].push(item)
            }
          })
        } else {
          noTagsList.push(item)
        }
      })

      allTags.forEach((t) => {
        const list = tagBuckets[t.id]
        if (list.length === 0) return
        const key = `tag-${t.id}`
        const isCollapsed = !!collapsedGroups[key]
        rowsList.push({
          type: 'header',
          key,
          label: t.name,
          count: list.length,
          doneCount: list.filter(isItemDone).length
        })
        if (!isCollapsed) {
          list.forEach((item) => {
            rowsList.push({ type: 'row', key: `${key}-${item.id}`, item })
          })
        }
      })

      if (noTagsList.length > 0) {
        const key = 'tag-none'
        const isCollapsed = !!collapsedGroups[key]
        rowsList.push({
          type: 'header',
          key,
          label: 'No Tags',
          count: noTagsList.length,
          doneCount: noTagsList.filter(isItemDone).length
        })
        if (!isCollapsed) {
          noTagsList.forEach((item) => {
            rowsList.push({ type: 'row', key: `${key}-${item.id}`, item })
          })
        }
      }
    }

    return rowsList
  }, [items, columns, allTags, grouping, collapsedGroups])

  const allSelected = useMemo(() => {
    if (items.length === 0) return false
    return items.every((item) => selectedIds.includes(item.id))
  }, [items, selectedIds])

  const handleSelectAllToggle = () => {
    if (allSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(items.map((i) => i.id))
    }
  }

  // visual order, so shift-click selects what's on screen
  const visibleItemIds = useMemo(
    () => flatRows.filter((r): r is Extract<DisplayRow, { type: 'row' }> => r.type === 'row').map((r) => r.item.id),
    [flatRows]
  )

  const handleRowSelectToggle = (id: string, e: React.MouseEvent) => {
    if (e.shiftKey && selectedIds.length > 0) {
      const lastSelectedId = selectedIds[selectedIds.length - 1]
      const lastIndex = visibleItemIds.indexOf(lastSelectedId)
      const currentIndex = visibleItemIds.indexOf(id)

      if (lastIndex !== -1 && currentIndex !== -1) {
        const start = Math.min(lastIndex, currentIndex)
        const end = Math.max(lastIndex, currentIndex)
        const slicedIds = visibleItemIds.slice(start, end + 1)

        setSelectedIds((prev) => {
          const union = new Set([...prev, ...slicedIds])
          return Array.from(union)
        })
        return
      }
    }

    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((x) => x !== id)
      } else {
        return [...prev, id]
      }
    })
  }

  const toggleGroupCollapse = (groupKey: string) => {
    setCollapsedGroups((prev) => {
      const next = { ...prev, [groupKey]: !prev[groupKey] }
      try {
        localStorage.setItem(`checkpoint_backlog_collapsed_${activeWorkspace}`, JSON.stringify(next))
      } catch {
        // ignore
      }
      return next
    })
  }

  // only with focus in the table and not in a text field
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const handleKeyDown = (e: KeyboardEvent) => {
      const isSelectAll = (e.ctrlKey || e.metaKey) && ((typeof e.key === 'string' && e.key.toLowerCase() === 'a') || e.code === 'KeyA')
      if (!isSelectAll) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      if (!container.contains(target)) return
      e.preventDefault()
      setSelectedIds(items.map((i) => i.id))
    }

    container.addEventListener('keydown', handleKeyDown)
    return () => container.removeEventListener('keydown', handleKeyDown)
  }, [items, setSelectedIds])

  const rowHeight = 40
  const totalHeight = flatRows.length * rowHeight
  const bodyScrollTop = Math.max(0, scrollTop - 40)
  const startIndex = Math.max(0, Math.floor(bodyScrollTop / rowHeight) - 6)
  const endIndex = Math.min(flatRows.length - 1, Math.ceil((bodyScrollTop + containerHeight) / rowHeight) + 6)

  const visibleRows = flatRows.slice(startIndex, endIndex + 1)
  const paddingTop = startIndex * rowHeight

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        flex: 1,
        height: '100%',
        overflow: 'hidden',
        background: 'var(--color-surface-1)',
        border: '1px solid var(--color-surface-offset)',
        borderRadius: 'var(--radius-lg)'
      }}
    >
      {/* single scroll surface keeps sticky header and virtualized rows locked on the same grid tracks */}
      <div
        ref={containerRef}
        style={{
          flex: 1,
          overflow: 'auto',
          position: 'relative'
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns,
            alignItems: 'center',
            height: '40px',
            width: '100%',
            background: 'var(--color-surface-2)',
            borderBottom: '1px solid var(--color-surface-offset)',
            fontWeight: 'var(--weight-semibold)',
            fontSize: 'var(--text-2xs)',
            color: 'var(--color-text-muted)',
            textTransform: 'uppercase',
            letterSpacing: '0.08em',
            position: 'sticky',
            top: 0,
            zIndex: 20,
            userSelect: 'none',
            transition: dragWidths ? 'none' : 'grid-template-columns 160ms cubic-bezier(0.2, 0.8, 0.2, 1)'
          }}
        >
        <div
          style={{
            width: '40px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <input
            type="checkbox"
            checked={allSelected}
            onChange={handleSelectAllToggle}
            aria-label="Select all tasks"
            className="backlog-checkbox clickable"
          />
        </div>

        {columnOrder.map((colKey, index) => {
          if (!visibleColumns[colKey]) return null
          const COLUMN_LABELS: Record<string, string> = {
            title: 'Title',
            status: 'Status',
            priority: 'Priority',
            tags: 'Tags',
            due_date: 'Due Date',
            created_at: 'Created',
            relations: 'Relations'
          }
          const label = COLUMN_LABELS[colKey] ?? (colKey.charAt(0).toUpperCase() + colKey.slice(1))

          const isSortable = ['title', 'status', 'priority', 'due_date', 'created_at', 'relations'].includes(colKey)
          const isSorted = sortBy === colKey

          return (
            <div
              key={colKey}
              style={{
                width: '100%',
                minWidth: 0,
                padding: '0 var(--space-3)',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                position: 'relative',
                borderRight: '1px solid var(--color-surface-offset)',
                boxSizing: 'border-box'
              }}
              className="backlog-col-header"
            >
              <div
                onClick={() => isSortable && onSortChange(colKey)}
                onKeyDown={(e) => {
                  if (isSortable && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    onSortChange(colKey)
                  }
                }}
                role={isSortable ? 'button' : undefined}
                tabIndex={isSortable ? 0 : undefined}
                className={isSortable ? 'backlog-header-sortable' : undefined}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                  cursor: isSortable ? 'pointer' : 'default',
                  color: isSorted ? 'var(--color-text-base)' : undefined,
                  flex: 1,
                  minWidth: 0,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
                {isSorted && (
                  <span className="backlog-sort-chevron" data-desc={sortDesc ? 'true' : 'false'}>
                    <ChevronUp size={11} />
                  </span>
                )}
              </div>

              <div className="column-reorder-buttons">
                <button
                  type="button"
                  disabled={index === 0}
                  aria-label={`Move ${label} column left`}
                  onClick={(e) => handleShiftLeft(colKey, e)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: '1px',
                    cursor: index === 0 ? 'default' : 'pointer',
                    color: 'var(--color-text-base)',
                    opacity: index === 0 ? 0.3 : 1,
                    display: 'flex'
                  }}
                >
                  <ChevronLeft size={10} />
                </button>
                <button
                  type="button"
                  disabled={index === columnOrder.length - 1}
                  aria-label={`Move ${label} column right`}
                  onClick={(e) => handleShiftRight(colKey, e)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: '1px',
                    cursor: index === columnOrder.length - 1 ? 'default' : 'pointer',
                    color: 'var(--color-text-base)',
                    opacity: index === columnOrder.length - 1 ? 0.3 : 1,
                    display: 'flex'
                  }}
                >
                  <ChevronRight size={10} />
                </button>
              </div>

              {visibleOrder.indexOf(colKey) < visibleOrder.length - 1 && (
                <div
                  onMouseDown={(e) => handleResizeStart(colKey, e)}
                  style={{
                    position: 'absolute',
                    right: '-4px',
                    top: 0,
                    bottom: 0,
                    width: '8px',
                    cursor: 'col-resize',
                    zIndex: 10,
                    display: 'flex',
                    justifyContent: 'center'
                  }}
                  className="col-resize-handle"
                  title="Drag to resize column"
                >
                  <div
                    style={{
                      width: resizingCol === colKey ? '2px' : '1px',
                      height: '100%',
                      background: resizingCol === colKey ? 'var(--color-secondary)' : 'transparent',
                      transition: 'background var(--duration-fast), width var(--duration-fast)'
                    }}
                    className="col-resize-line"
                  />
                </div>
              )}
            </div>
          )
        })}

        <div style={{ width: '36px', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
          <button
            onClick={() => setShowVisibilityMenu(!showVisibilityMenu)}
            className="text-muted hover-text-base"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              padding: '4px'
            }}
            title="Toggle Columns"
          >
            <Eye size={13} />
          </button>

          {showVisibilityMenu && (
            <>
              <div
                style={{
                  position: 'fixed',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  zIndex: 99
                }}
                onClick={() => setShowVisibilityMenu(false)}
              />
              <div
                style={{
                  position: 'absolute',
                  top: '100%',
                  right: 0,
                  marginTop: '4px',
                  background: 'var(--color-surface-elevated)',
                  border: '1px solid var(--color-surface-offset)',
                  borderRadius: 'var(--radius-md)',
                  boxShadow: 'var(--shadow-lg)',
                  padding: '6px 0',
                  minWidth: '130px',
                  zIndex: 100,
                  display: 'flex',
                  flexDirection: 'column'
                }}
              >
                {columnOrder.map((colKey) => {
                  const label =
                    colKey === 'due_date'
                      ? 'Due Date'
                      : colKey === 'created_at'
                      ? 'Created'
                      : colKey.charAt(0).toUpperCase() + colKey.slice(1)
                  return (
                    <label
                      key={colKey}
                      className="hover-bg-offset"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: 'var(--space-1-5) var(--space-3)',
                        fontSize: 'var(--text-xs)',
                        color: 'var(--color-text-base)',
                        cursor: 'pointer'
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={!!visibleColumns[colKey]}
                        onChange={() => onColumnVisibilityToggle(colKey)}
                        className="clickable"
                      />
                      <span>{label}</span>
                    </label>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </div>


        {flatRows.length === 0 ? (
          <div
            style={{
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 'var(--space-3)',
              padding: 'var(--space-6)'
            }}
          >
            <div style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              background: 'var(--color-surface-2)',
              border: '1px solid var(--color-surface-offset)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 'var(--space-1)'
            }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--color-text-faint)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
                <rect x="9" y="3" width="6" height="4" rx="1" />
                <line x1="9" y1="12" x2="15" y2="12" />
                <line x1="9" y1="16" x2="13" y2="16" />
              </svg>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-semibold)', color: 'var(--color-text-base)', marginBottom: '4px' }}>
                No tasks found
              </div>
              <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-faint)', maxWidth: '220px', lineHeight: 1.6 }}>
                Create your first task or adjust your search and filter criteria.
              </div>
            </div>
          </div>
        ) : (
          <div
            style={{
              height: `${totalHeight}px`,
              position: 'relative',
              width: '100%'
            }}
          >
            <div
              style={{
                transform: `translateY(${paddingTop}px)`,
                width: '100%'
              }}
            >
              {visibleRows.map((row) => {
                if (row.type === 'header') {
                  const isCollapsed = !!collapsedGroups[row.key]
                  return (
                    <div
                      key={row.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => toggleGroupCollapse(row.key)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          toggleGroupCollapse(row.key)
                        }
                      }}
                      className="backlog-group-header"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        height: '40px',
                        padding: '0 var(--space-4)',
                        background: 'var(--color-surface-2)',
                        borderBottom: '1px solid var(--color-surface-offset)',
                        cursor: 'pointer',
                        fontSize: 'var(--text-xs)',
                        fontWeight: 'var(--weight-bold)',
                        color: 'var(--color-text-base)',
                        gap: 'var(--space-2)',
                        userSelect: 'none',
                      }}
                    >
                      {isCollapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                      <span>{row.label}</span>
                      <span
                        style={{
                          fontSize: 'var(--text-2xs)',
                          color: 'var(--color-text-muted)',
                          background: 'var(--color-surface-offset)',
                          padding: '1px 6px',
                          borderRadius: '10px'
                        }}
                      >
                        {row.count}
                      </span>
                      {/* done / total for this group */}
                      <div
                        title={`${row.doneCount} of ${row.count} done`}
                        style={{
                          width: '72px',
                          height: '4px',
                          borderRadius: 'var(--radius-full)',
                          background: 'var(--color-surface-offset)',
                          overflow: 'hidden',
                          flexShrink: 0
                        }}
                      >
                        <div
                          style={{
                            width: row.count > 0 ? `${(row.doneCount / row.count) * 100}%` : '0%',
                            height: '100%',
                            background: 'var(--color-secondary)',
                            borderRadius: 'var(--radius-full)',
                            transition: 'width var(--duration-fast)'
                          }}
                        />
                      </div>
                      <span
                        style={{
                          fontSize: 'var(--text-xs)',
                          color: 'var(--color-text-faint)',
                          fontWeight: 'var(--weight-normal)',
                          textTransform: 'none',
                          letterSpacing: 0
                        }}
                      >
                        {row.doneCount}/{row.count} done
                      </span>
                    </div>
                  )
                }

                return (
                  <BacklogRow
                    key={row.key}
                    item={row.item}
                    columns={columns}
                    visibleColumns={visibleColumns}
                    columnOrder={columnOrder}
                    gridTemplateColumns={gridTemplateColumns}
                    isResizing={dragWidths !== null}
                    isSelected={selectedIds.includes(row.item.id)}
                    onSelectToggle={handleRowSelectToggle}
                    onRowDoubleClick={onRowDoubleClick}
                    onUpdateField={onUpdateField}
                  />
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
