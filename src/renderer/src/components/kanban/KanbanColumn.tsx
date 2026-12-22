import React, { useState, useEffect, useRef } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import KanbanCard from './KanbanCard'
import { CardWindowContext, createCardWindow, EAGER_CARDS } from './cardWindow'
import ColorPicker from '../ui/ColorPicker'
import { Trash2, Edit2, Check, Plus, X, GripVertical, MoreHorizontal, ChevronRight, ChevronLeft } from 'lucide-react'
import type { Item } from '../../../../shared/types'
import { sameCardDisplay, type CardDisplay, type ColumnSort } from '../../lib/boardConfig'
import { getTextColorForBackground } from '../../lib/contrast'
import { useConfirm } from '../ui/ConfirmDialog'
import ColorSwatchButtons from '../ui/ColorSwatchButtons'

interface KanbanColumnProps {
  id: string
  name: string
  wipLimit: number | null
  color?: string
  colorMode?: 'header' | 'full'
  cards: Item[]
  onRename: (id: string, newName: string, newWipLimit: number | null, color?: string, colorMode?: 'header' | 'full') => void
  onDelete: (id: string) => void
  onCardClick: (id: string) => void
  onCardDelete: (id: string) => void
  onCardConvertToTask: (id: string) => void
  /** true once the card is made, so the box can clear for the next one */
  onAddCard?: (columnId: string, title: string) => Promise<boolean>
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>
  onCardUpdate?: (id: string, patch: Partial<Item>) => Promise<void>
  onClearColumn?: (columnId: string) => void
  onArchiveColumn?: (columnId: string) => void
  isReadOnly?: boolean
  /** cards stay in place, just hidden */
  collapsed?: boolean
  onToggleCollapse?: (columnId: string) => void
  /** persistent display order */
  sort?: ColumnSort
  onSetSort?: (columnId: string, sort: ColumnSort) => void
  /** definition of done, under the name */
  description?: string
  /** forwarded to every card */
  cardDisplay?: CardDisplay
  /** null for nowhere */
  dropSlot?: number | null
  /** so the gap matches its footprint */
  dropHeight?: number
  /** remote peer drags for cards in this column */
  remoteCardDrags?: Map<string, { peerId: string; name: string; color: string }>
  /** remote drop indicators hovering over this column */
  remoteDropTargets?: Array<{ peerId: string; name: string; color: string; beforeCardId?: string }>
  selectedIds?: Set<string>
  onToggleCardSelect?: (id: string) => void
}

interface ColumnBodyProps extends KanbanColumnProps {
  nodeRef: (element: HTMLElement | null) => void
  /** the pointer is on the column itself, not one of its cards */
  pointedAt: boolean
}

function MenuItem({ label, onClick, danger = false }: { label: string; onClick: () => void; danger?: boolean }) {
  const [hover, setHover] = useState(false)
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: hover ? 'var(--color-surface-offset)' : 'transparent',
        border: 'none',
        padding: '6px 12px',
        fontSize: 'var(--text-xs)',
        color: danger ? 'var(--color-error)' : hover ? 'var(--color-text-base)' : 'var(--color-text-muted)',
        textAlign: 'left',
        cursor: 'pointer',
        display: 'block',
        width: '100%',
        transition: 'background var(--duration-fast), color var(--duration-fast)'
      }}
    >
      {label}
    </button>
  )
}

/** where the card will land, same dashed outline as its origin; warns when over WIP */
function DropPlaceholder({ height, warn }: { height: number; warn: boolean }) {
  return (
    <div
      aria-hidden
      className="card-drop-slot"
      style={{
        height: `${height}px`,
        flexShrink: 0,
        borderRadius: 'var(--radius-md)',
        border: `2px dashed ${warn ? 'var(--color-warning)' : 'var(--color-secondary)'}`,
        background: warn ? 'var(--color-warning-muted)' : 'var(--color-secondary-muted)'
      }}
    />
  )
}

function ColumnBody({
  id,
  name,
  wipLimit,
  color,
  colorMode,
  cards,
  onRename,
  onDelete,
  onCardClick,
  onCardDelete,
  onCardConvertToTask,
  onAddCard,
  dragHandleProps,
  onCardUpdate,
  onClearColumn,
  onArchiveColumn,
  isReadOnly = false,
  collapsed = false,
  onToggleCollapse,
  sort = 'manual',
  onSetSort,
  description,
  cardDisplay,
  dropSlot = null,
  dropHeight = 0,
  remoteCardDrags,
  remoteDropTargets,
  selectedIds,
  onToggleCardSelect,
  nodeRef,
  pointedAt
}: ColumnBodyProps) {
  const confirm = useConfirm()

  const [isEditing, setIsEditing] = useState(false)
  const [editName, setEditName] = useState(name)
  // one per column for its life, watching its own scroller
  const [cardWindow] = useState(createCardWindow)
  const [editWip, setEditWip] = useState<number | null>(wipLimit)
  const [editColor, setEditColor] = useState<string | undefined>(color)
  const [editColorMode, setEditColorMode] = useState<'header' | 'full'>(colorMode || 'header')
  const [headerHover, setHeaderHover] = useState(false)
  const [showMenu, setShowMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  // onBlur and onMouseDown both fire on confirm
  const saveInProgressRef = React.useRef(false)

  useEffect(() => {
    if (!showMenu) return
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showMenu])

  // follow external renames
  useEffect(() => { setEditName(name) }, [name])
  useEffect(() => { setEditWip(wipLimit) }, [wipLimit])
  useEffect(() => { setEditColor(color) }, [color])
  useEffect(() => { setEditColorMode(colorMode || 'header') }, [colorMode])

  const handleRenameSubmit = () => {
    if (saveInProgressRef.current) return
    saveInProgressRef.current = true
    setIsEditing(false)
    if (editName.trim()) {
      onRename(id, editName.trim(), editWip, editColor, editColorMode)
    } else {
      setEditName(name)
      setEditWip(wipLimit)
      setEditColor(color)
      setEditColorMode(colorMode || 'header')
    }
    // reset after a tick so the next edit works
    setTimeout(() => { saveInProgressRef.current = false }, 0)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') handleRenameSubmit()
    if (e.key === 'Escape') {
      setIsEditing(false)
      setEditName(name)
      setEditWip(wipLimit)
      setEditColor(color)
      setEditColorMode(colorMode || 'header')
    }
  }

  const isWipExceeded = wipLimit !== null && cards.length > wipLimit
  const cardIds = cards.map(c => c.id)

  /** the droppable misses the pointer over cards, so light up for a held gap too */
  const isOver = pointedAt || dropSlot !== null

  // warn on the gap itself, not after
  const dropExceedsWip = dropSlot !== null && wipLimit !== null && cards.length >= wipLimit

  // about one card line when the rect was never measured
  const slotHeight = dropHeight > 0 ? dropHeight : 56

  // defaults can't be deleted
  const isDefaultCol = id === 'open' || id === 'done' || id === 'in_progress' || id === 'in_review'

  const statusAccent: Record<string, string> = {
    open:        '#71717a',
    in_progress: '#3b82f6',
    in_review:   '#f97316',
    done:        '#10b981'
  }

  const activeColor = editColor !== undefined ? editColor : color
  const activeColorMode = editColorMode || colorMode || 'header'
  const isFullCol = activeColorMode === 'full' && !!activeColor
  const accentColor = isWipExceeded
    ? 'var(--color-warning)'
    : (activeColor || statusAccent[id] || 'var(--color-primary)')
  const colTextColor = isFullCol ? getTextColorForBackground(activeColor) : 'var(--color-text-muted)'

  // droppable stays attached so cards can drop onto a collapsed strip
  if (collapsed) {
    return (
      <div
        ref={nodeRef}
        id={`kanban-col-${id}`}
        {...(!isReadOnly ? dragHandleProps : undefined)}
        style={{
          width: '48px',
          minWidth: '48px',
          flex: '0 0 48px',
          backgroundColor: isOver ? 'var(--color-surface-2)' : 'var(--kanban-column-bg)',
          borderRadius: 'var(--radius-lg)',
          border: isOver ? `1px solid ${accentColor}` : '1px solid var(--color-surface-offset)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          height: '100%',
          overflow: 'hidden',
          boxShadow: 'var(--shadow-sm)',
          cursor: 'pointer',
          touchAction: !isReadOnly ? 'none' : undefined
        }}
        onClick={() => onToggleCollapse?.(id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onToggleCollapse?.(id)
          } else {
            dragHandleProps?.onKeyDown?.(e)
          }
        }}
        tabIndex={0}
        role="button"
        aria-label={`Expand ${name} column`}
        title={`Click to expand ${name} column`}
      >
        <div style={{ height: '3px', width: '100%', backgroundColor: accentColor, flexShrink: 0 }} />
        <div style={{ color: 'var(--color-text-muted)', padding: 'var(--space-2) 0', width: '100%', display: 'flex', justifyContent: 'center' }}><ChevronRight size={14} /></div>
        <div
          style={{
            fontSize: 'var(--text-xs)',
            fontWeight: 'var(--weight-semibold)',
            color: 'var(--color-text-base)',
            // rotated so long names fit 48px
            writingMode: 'vertical-rl',
            transform: 'rotate(180deg)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            maxHeight: '60%',
            marginTop: 'var(--space-2)'
          }}
        >
          {name}
        </div>
        <div style={{
          marginTop: 'auto',
          marginBottom: 'var(--space-3)',
          fontSize: 'var(--text-xs)',
          fontWeight: 'var(--weight-semibold)',
          color: 'var(--color-text-muted)',
          fontVariantNumeric: 'tabular-nums'
        }}>
          {cards.length}
        </div>
      </div>
    )
  }

  return (
    <div
      // the whole column: header and Add card count as aimed at it
      ref={nodeRef}
      id={`kanban-col-${id}`}
      style={{
        width: '300px',
        minWidth: '280px',
        maxWidth: '340px',
        flex: '0 0 300px',
        backgroundColor: isOver
          ? 'var(--color-surface-2)'
          : (isFullCol ? activeColor : 'var(--kanban-column-bg)'),
        borderRadius: 'var(--radius-lg)',
        border: isOver
          ? `1px solid ${accentColor}`
          : (isFullCol ? `1px solid ${activeColor}` : '1px solid var(--color-surface-offset)'),
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        maxHeight: '100%',
        minHeight: 0,
        transition: isOver ? 'none' : 'background-color 150ms ease, border-color 150ms ease',
        overflow: 'hidden',
        boxShadow: isOver
          ? `0 0 0 2px ${accentColor}30, var(--shadow-sm)`
          : 'var(--shadow-sm)'
      }}
    >
      <div
        className="col-top-bar"
        style={{
          height: '3px',
          backgroundColor: isFullCol ? 'transparent' : accentColor,
          flexShrink: 0,
          borderRadius: 'var(--radius-lg) var(--radius-lg) 0 0'
        }}
      />

      <div
        onMouseEnter={() => setHeaderHover(true)}
        onMouseLeave={() => setHeaderHover(false)}
        style={{
          padding: '10px var(--space-4) 10px var(--space-3)',
          borderBottom: '1px solid var(--color-surface-offset)',
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--space-2)',
          background: 'transparent',
          flexShrink: 0
        }}
      >
        <div
          {...(!isEditing && !isReadOnly ? dragHandleProps : undefined)}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 'var(--space-2)',
            flex: 1,
            minWidth: 0,
            cursor: !isEditing && !isReadOnly ? 'grab' : undefined,
            touchAction: !isEditing && !isReadOnly ? 'none' : undefined
          }}
        >
          {!isReadOnly && (
            <div
              style={{
                color: headerHover
                  ? (isFullCol ? colTextColor : 'var(--color-balance)')
                  : (isFullCol ? colTextColor + '80' : 'var(--color-text-faint)'),
                opacity: headerHover ? 1 : 0.45,
                flexShrink: 0,
                display: 'flex',
                alignItems: 'center',
                transition: 'color 100ms ease, opacity 100ms ease'
              }}
            >
              <GripVertical size={14} />
            </div>
          )}

          <div className="fill">
          {isEditing ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', width: '100%', padding: '2px 0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', width: '100%' }}>
                <input
                  type="text"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  onKeyDown={handleKeyDown}
                  autoFocus
                  placeholder="Column Name"
                  style={{
                    flex: 1,
                    background: 'var(--color-surface-2)',
                    border: `1px solid ${accentColor}`,
                    color: 'var(--color-text-base)',
                    borderRadius: '4px',
                    padding: '4px 8px',
                    fontSize: 'var(--text-xs)',
                    fontWeight: 'var(--weight-bold)',
                    letterSpacing: 'var(--tracking-wide)',
                    textTransform: 'uppercase'
                  }}
                />
                <input
                  type="number"
                  value={editWip ?? ''}
                  onChange={e => {
                    const val = e.target.value
                    setEditWip(val === '' ? null : Math.max(0, parseInt(val)))
                  }}
                  onKeyDown={handleKeyDown}
                  placeholder="WIP"
                  title="WIP Limit (optional)"
                  style={{
                    width: '50px',
                    background: 'var(--color-surface-2)',
                    border: `1px solid ${accentColor}`,
                    color: 'var(--color-text-base)',
                    borderRadius: '4px',
                    padding: '4px 4px',
                    fontSize: 'var(--text-xs)',
                    fontWeight: 'var(--weight-bold)'
                  }}
                />
                <button
                  onMouseDown={handleRenameSubmit}
                  title="Save Column Changes"
                  style={{
                    background: 'var(--color-secondary)',
                    border: 'none',
                    color: 'var(--color-text-inverted)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '4px 6px',
                    borderRadius: '4px',
                    flexShrink: 0
                  }}
                >
                  <Check size={13} strokeWidth={2.5} />
                </button>
                <button
                  onMouseDown={() => {
                    setIsEditing(false)
                    setEditName(name)
                    setEditWip(wipLimit)
                    setEditColor(color)
                    setEditColorMode(colorMode || 'header')
                  }}
                  title="Cancel"
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--color-surface-offset)',
                    color: 'var(--color-text-muted)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '4px 6px',
                    borderRadius: '4px',
                    flexShrink: 0
                  }}
                >
                  <X size={13} />
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', background: 'var(--color-surface-2)', padding: '6px 8px', borderRadius: '6px', border: '1px solid var(--color-surface-offset)' }}>
                <div className="row-between">
                  <span style={{ fontSize: 'var(--text-2xs)', fontWeight: 'var(--weight-bold)', color: 'var(--color-text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Theme & Display Mode
                  </span>
                </div>

                <div className="flex-4px">
                  <button
                    type="button"
                    onClick={() => {
                      setEditColorMode('header')
                      onRename(id, editName.trim() || name, editWip, editColor, 'header')
                    }}
                    style={{
                      flex: 1,
                      padding: '3px 6px',
                      fontSize: 'var(--text-2xs)',
                      fontWeight: 'var(--weight-bold)',
                      borderRadius: '4px',
                      border: (editColorMode !== 'full') ? '1px solid var(--color-secondary)' : '1px solid var(--color-surface-offset)',
                      background: (editColorMode !== 'full') ? 'var(--color-secondary)' : 'transparent',
                      color: (editColorMode !== 'full') ? 'var(--color-text-inverted)' : 'var(--color-text-base)',
                      cursor: 'pointer'
                    }}
                  >
                    Header Accent
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditColorMode('full')
                      onRename(id, editName.trim() || name, editWip, editColor, 'full')
                    }}
                    style={{
                      flex: 1,
                      padding: '3px 6px',
                      fontSize: 'var(--text-2xs)',
                      fontWeight: 'var(--weight-bold)',
                      borderRadius: '4px',
                      border: (editColorMode === 'full') ? '1px solid var(--color-secondary)' : '1px solid var(--color-surface-offset)',
                      background: (editColorMode === 'full') ? 'var(--color-secondary)' : 'transparent',
                      color: (editColorMode === 'full') ? 'var(--color-text-inverted)' : 'var(--color-text-base)',
                      cursor: 'pointer'
                    }}
                  >
                    Full Column Fill
                  </button>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', alignItems: 'center', marginTop: '2px' }}>
                  <ColorSwatchButtons
                    value={editColor}
                    onPick={nextCol => {
                      setEditColor(nextCol)
                      onRename(id, editName.trim() || name, editWip, nextCol, editColorMode)
                    }}
                  />
                  <ColorPicker
                    value={editColor || ''}
                    onLiveDomUpdate={cVal => {
                      const colEl = document.getElementById(`kanban-col-${id}`)
                      if (colEl) {
                        if (editColorMode === 'full') colEl.style.backgroundColor = cVal
                        else {
                          const bar = colEl.querySelector('.col-top-bar') as HTMLElement
                          if (bar) bar.style.backgroundColor = cVal
                        }
                      }
                    }}
                    onCommit={cVal => {
                      const nextCol = cVal || undefined
                      setEditColor(nextCol)
                      onRename(id, editName.trim() || name, editWip, nextCol, editColorMode)
                    }}
                    swatchSize={20}
                    hexInputWidth={58}
                  />
                </div>
              </div>

              {!isDefaultCol && (
                <div style={{ marginTop: '6px', paddingTop: '6px', borderTop: '1px solid var(--color-surface-offset)', display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    onClick={async () => {
                      const confirmed = await confirm({
                        title: 'Delete column',
                        message: `Are you sure you want to delete the column "${name}"?`,
                        confirmText: 'Delete Column',
                        isDestructive: true
                      })
                      if (confirmed) {
                        onDelete(id)
                        setIsEditing(false)
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '4px 8px',
                      fontSize: 'var(--text-xs)',
                      fontWeight: 'bold',
                      color: 'var(--color-error)',
                      background: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid rgba(239, 68, 68, 0.3)',
                      borderRadius: '4px',
                      cursor: 'pointer'
                    }}
                  >
                    <Trash2 size={11} />
                    <span>Delete Column</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="row">
              <h3
                onDoubleClick={() => { if (!isReadOnly) setIsEditing(true) }}
                style={{
                  margin: 0,
                  fontSize: 'var(--text-2xs)',
                  fontWeight: 'var(--weight-bold)',
                  color: isWipExceeded ? 'var(--color-warning)' : colTextColor,
                  textTransform: 'uppercase',
                  letterSpacing: 'var(--tracking-widest)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  cursor: isReadOnly ? 'default' : 'grab',
                  userSelect: 'none'
                }}
                // definition of done rides the tooltip instead of a second header row
                title={description ? `${name}, ${description}` : 'Double-click to rename'}
              >
                {name}
              </h3>

              <span style={{
                fontSize: 'var(--text-2xs)',
                fontWeight: 'var(--weight-bold)',
                background: isWipExceeded
                  ? 'var(--color-warning)'
                  : (isFullCol ? (colTextColor === '#ffffff' ? 'rgba(255,255,255,0.25)' : 'rgba(0,0,0,0.15)') : 'var(--color-surface-offset)'),
                color: isWipExceeded
                  ? 'var(--color-text-inverted)'
                  : colTextColor,
                padding: '1px 6px',
                borderRadius: 'var(--radius-full)',
                flexShrink: 0,
                lineHeight: '16px'
              }}>
                {cards.length}
                {wipLimit !== null && ` / ${wipLimit}`}
              </span>
            </div>
          )}
        </div>
        </div>

        {/* visible on header hover */}
        {!isEditing && !isReadOnly && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '2px',
            opacity: headerHover || showMenu ? 1 : 0,
            transition: 'opacity 100ms ease',
            flexShrink: 0
          }}>
            <HeaderBtn title={`Collapse ${name} column`} aria-label={`Collapse ${name} column`} onClick={() => onToggleCollapse?.(id)} colTextColor={isFullCol ? colTextColor : undefined}>
              <ChevronLeft size={11} />
            </HeaderBtn>
            <HeaderBtn title="Rename & Settings" onClick={() => setIsEditing(true)} colTextColor={isFullCol ? colTextColor : undefined}>
              <Edit2 size={11} />
            </HeaderBtn>
            
            <div className="relative" ref={menuRef}>
              <HeaderBtn title="List Actions" onClick={() => setShowMenu(!showMenu)} colTextColor={isFullCol ? colTextColor : undefined}>
                <MoreHorizontal size={11} />
              </HeaderBtn>
              
              {showMenu && (
                <div style={{
                  position: 'absolute',
                  top: '100%',
                  right: 0,
                  marginTop: '4px',
                  background: 'var(--color-surface-elevated)',
                  border: '1px solid var(--color-surface-offset)',
                  borderRadius: 'var(--radius-md)',
                  boxShadow: 'var(--shadow-md)',
                  minWidth: '180px',
                  zIndex: 150,
                  display: 'flex',
                  flexDirection: 'column',
                  padding: '6px 0'
                }}>
                  {/* a view order, not a reshuffle: the old entries destroyed the manual order */}
                  <MenuItem
                    label={`${sort === 'manual' ? '✓ ' : ''}Order: Manual`}
                    onClick={() => { onSetSort?.(id, 'manual'); setShowMenu(false) }}
                  />
                  <MenuItem
                    label={`${sort === 'priority' ? '✓ ' : ''}Order: Priority`}
                    onClick={() => { onSetSort?.(id, 'priority'); setShowMenu(false) }}
                  />
                  <MenuItem
                    label={`${sort === 'due' ? '✓ ' : ''}Order: Due Date`}
                    onClick={() => { onSetSort?.(id, 'due'); setShowMenu(false) }}
                  />
                  <div className="rule" />
                  <MenuItem
                    label="Collapse Column"
                    onClick={() => { onToggleCollapse?.(id); setShowMenu(false) }}
                  />
                  <div className="rule" />
                  <MenuItem
                    label="Archive All Cards"
                    onClick={async () => {
                      const confirmed = await confirm({
                        title: 'Archive column',
                        message: 'Archive all cards in this column?',
                        confirmText: 'Archive'
                      })
                      if (confirmed) {
                        onClearColumn?.(id)
                        setShowMenu(false)
                      }
                    }}
                  />
                  <MenuItem
                    label="Archive List"
                    onClick={() => { onArchiveColumn?.(id); setShowMenu(false) }}
                  />
                  {!isDefaultCol && (
                    <>
                      <div className="rule" />
                      <MenuItem
                        label="Delete Column"
                        onClick={() => { onDelete(id); setShowMenu(false) }}
                        danger
                      />
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* WIP fill */}
      {wipLimit !== null && wipLimit > 0 && (
        <div style={{ height: '3px', margin: '0 var(--space-3) 2px', background: 'var(--color-surface-offset)', borderRadius: '2px', overflow: 'hidden', flexShrink: 0 }}>
          <div style={{
            height: '100%',
            width: `${Math.min(100, (cards.length / wipLimit) * 100)}%`,
            background: isWipExceeded ? 'var(--color-warning)' : accentColor,
            transition: 'width 200ms ease, background-color 200ms ease'
          }} />
        </div>
      )}

      <div
        ref={cardWindow.setRoot}
        style={{
          flex: 1,
          padding: 'var(--space-3)',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 'var(--space-2)',
          minHeight: '80px'
        }}
      >
        <CardWindowContext.Provider value={cardWindow}>
        <SortableContext items={cardIds} strategy={verticalListSortingStrategy}>
          {cards.map((card, i) => (
            <React.Fragment key={card.id}>
              {dropSlot === i && <DropPlaceholder height={slotHeight} warn={dropExceedsWip} />}
              {remoteDropTargets?.filter(t => t.beforeCardId === card.id).map(t => (
                <div
                  key={`remote-target-${t.peerId}-${card.id}`}
                  style={{
                    padding: '6px 10px',
                    borderRadius: 'var(--radius-md)',
                    border: `2px dashed ${t.color}`,
                    background: `${t.color}15`,
                    color: t.color,
                    fontSize: 'var(--text-xs)',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px'
                  }}
                >
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: t.color }} />
                  {t.name} dropping here...
                </div>
              ))}
              <KanbanCard
                card={card}
                onClick={onCardClick}
                onDelete={onCardDelete}
                onConvertToTask={onCardConvertToTask}
                onUpdate={onCardUpdate}
                display={cardDisplay}
                remoteDrag={remoteCardDrags?.get(card.id)}
                eager={i < EAGER_CARDS}
                selected={selectedIds?.has(card.id) ?? false}
                selectionActive={Boolean(selectedIds && selectedIds.size > 0)}
                onToggleSelect={onToggleCardSelect}
              />
            </React.Fragment>
          ))}
          {dropSlot === cards.length && <DropPlaceholder height={slotHeight} warn={dropExceedsWip} />}
          {remoteDropTargets?.filter(t => !t.beforeCardId || !cards.some(c => c.id === t.beforeCardId)).map(t => (
            <div
              key={`remote-target-${t.peerId}-end`}
              style={{
                padding: '6px 10px',
                borderRadius: 'var(--radius-md)',
                border: `2px dashed ${t.color}`,
                background: `${t.color}15`,
                color: t.color,
                fontSize: 'var(--text-xs)',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '6px'
              }}
            >
              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: t.color }} />
              {t.name} dropping here...
            </div>
          ))}
        </SortableContext>
        </CardWindowContext.Provider>


        {cards.length === 0 && (
          <div style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            border: `2px dashed ${isFullCol ? (colTextColor === '#ffffff' ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.2)') : 'var(--color-surface-offset)'}`,
            borderRadius: 'var(--radius-md)',
            color: isFullCol ? colTextColor : 'var(--color-text-faint)',
            fontSize: 'var(--text-xs)',
            fontWeight: isFullCol ? 'var(--weight-medium)' : 'normal',
            textAlign: 'center',
            padding: 'var(--space-8) var(--space-4)',
            userSelect: 'none',
            minHeight: '80px',
            background: isOver ? `${accentColor}08` : 'transparent',
            transition: isOver ? 'none' : 'background 150ms ease, border-color 150ms ease',
            borderColor: isOver ? `${accentColor}60` : undefined
          }}>
            {isOver ? '✦ Drop here' : 'No cards yet'}
          </div>
        )}
      </div>

      {onAddCard && !isReadOnly && (
        <AddCardFooter columnId={id} onAdd={title => onAddCard(id, title)} accentColor={accentColor} colTextColor={isFullCol ? colTextColor : undefined} isFullCol={isFullCol} />
      )}
    </div>
  )
}

function HeaderBtn({
  children, title, onClick, danger = false, colTextColor, ariaLabel, 'aria-label': ariaLabelKebab
}: {
  children: React.ReactNode
  title: string
  onClick: () => void
  danger?: boolean
  colTextColor?: string
  ariaLabel?: string
  'aria-label'?: string
}) {
  const [hover, setHover] = useState(false)
  const textColor = colTextColor || 'var(--color-text-muted)'
  return (
    <button
      title={title}
      aria-label={ariaLabel || ariaLabelKebab || title}
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: hover
          ? (danger ? 'rgba(239,68,68,0.15)' : (colTextColor ? (colTextColor === '#ffffff' ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)') : 'var(--color-surface-offset)'))
          : 'transparent',
        border: 'none',
        color: hover
          ? (danger ? 'var(--color-error)' : (colTextColor || 'var(--color-text-base)'))
          : textColor,
        cursor: 'pointer',
        padding: '4px',
        borderRadius: '4px',
        display: 'flex',
        alignItems: 'center',
        transition: 'background 100ms ease, color 100ms ease'
      }}
    >
      {children}
    </button>
  )
}

/** opens one column's add box from outside the board */
export const KANBAN_COMPOSE_EVENT = 'kanban-compose'

/** typed in place: Enter adds the card and leaves the box open for the next, Esc puts it away */
function AddCardFooter({ columnId, onAdd, accentColor, colTextColor, isFullCol }: { columnId: string; onAdd: (title: string) => Promise<boolean>; accentColor: string; colTextColor?: string; isFullCol?: boolean }) {
  const [hover, setHover] = useState(false)
  const [composing, setComposing] = useState(false)

  // asked for from outside, the palette's New card
  useEffect(() => {
    const open = (e: Event): void => {
      if ((e as CustomEvent<{ columnId: string }>).detail?.columnId === columnId) setComposing(true)
    }
    window.addEventListener(KANBAN_COMPOSE_EVENT, open)
    return () => window.removeEventListener(KANBAN_COMPOSE_EVENT, open)
  }, [columnId])
  const [draft, setDraft] = useState('')
  const [adding, setAdding] = useState(false)

  const submit = async (): Promise<void> => {
    const title = draft.trim()
    if (!title || adding) return
    setAdding(true)
    try {
      if (await onAdd(title)) setDraft('')
    } finally {
      setAdding(false)
    }
  }

  if (composing) {
    return (
      <div style={{ margin: 'var(--space-2) var(--space-3) var(--space-3)', display: 'flex', flexDirection: 'column', gap: 'var(--space-1-5)', flexShrink: 0 }}>
        <textarea
          autoFocus
          value={draft}
          rows={2}
          placeholder="Card title"
          aria-label="New card title"
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit() }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setComposing(false); setDraft('') }
          }}
          // clicking away from an empty box puts it away; typed words stay put
          onBlur={() => { if (!draft.trim()) setComposing(false) }}
          style={{
            resize: 'none', padding: 'var(--space-2)',
            background: 'var(--color-surface-1)', color: 'var(--color-text-base)',
            border: '1px solid var(--color-secondary)', borderRadius: 'var(--radius-md)',
            fontFamily: 'inherit', fontSize: 'var(--text-sm)', lineHeight: 1.4
          }}
        />
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="text-micro-dim">Enter to add, Esc to stop</span>
          <button
            type="button"
            onMouseDown={e => e.preventDefault()}
            onClick={() => { void submit() }}
            disabled={!draft.trim() || adding}
            className="btn-primary"
            style={{ padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-xs)' }}
          >
            {adding ? 'Adding…' : 'Add card'}
          </button>
        </div>
      </div>
    )
  }
  const textColor = isFullCol ? colTextColor : (hover ? 'var(--color-text-muted)' : 'var(--color-text-faint)')
  const borderColor = isFullCol
    ? (colTextColor === '#ffffff' ? 'rgba(255,255,255,0.4)' : 'rgba(0,0,0,0.3)')
    : (hover ? accentColor + '80' : 'var(--color-surface-offset)')
  const bg = hover
    ? (isFullCol ? (colTextColor === '#ffffff' ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.1)') : 'var(--color-surface-2)')
    : 'transparent'

  return (
    <button
      onClick={() => setComposing(true)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        margin: 'var(--space-2) var(--space-3) var(--space-3)',
        padding: 'var(--space-2)',
        background: bg,
        border: `1px dashed ${borderColor}`,
        borderRadius: 'var(--radius-md)',
        color: textColor,
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--space-1-5)',
        fontSize: 'var(--text-xs)',
        fontWeight: 'var(--weight-bold)',
        transition: 'background 120ms ease, border-color 120ms ease, color 120ms ease',
        flexShrink: 0
      }}
    >
      <Plus size={13} strokeWidth={2.5} />
      Add card
    </button>
  )
}

function areKanbanColumnPropsEqual(prev: KanbanColumnProps, next: KanbanColumnProps) {
  if (prev.isReadOnly !== next.isReadOnly) return false
  if (
    prev.dragHandleProps?.onPointerDown !== next.dragHandleProps?.onPointerDown ||
    prev.dragHandleProps?.onKeyDown !== next.dragHandleProps?.onKeyDown ||
    prev.dragHandleProps?.['aria-pressed'] !== next.dragHandleProps?.['aria-pressed']
  ) return false
  // only the column under the pointer gets a slot
  if (prev.dropSlot !== next.dropSlot || prev.dropHeight !== next.dropHeight) return false
  if (prev.id !== next.id || prev.name !== next.name || prev.wipLimit !== next.wipLimit) return false
  if (prev.color !== next.color || prev.colorMode !== next.colorMode) return false
  // the inner memo dropped the same props as the outer
  if (prev.collapsed !== next.collapsed) return false
  if (prev.sort !== next.sort || prev.description !== next.description) return false
  if (!sameCardDisplay(prev.cardDisplay, next.cardDisplay)) return false
  if (prev.cards.length !== next.cards.length) return false
  for (let i = 0; i < prev.cards.length; i++) {
    if (prev.cards[i] !== next.cards[i]) return false
  }
  if (prev.onToggleCardSelect !== next.onToggleCardSelect) return false
  if (prev.selectedIds !== next.selectedIds) {
    if ((prev.selectedIds?.size ?? 0) > 0 !== (next.selectedIds?.size ?? 0) > 0) return false
    for (let i = 0; i < next.cards.length; i++) {
      const id = next.cards[i].id
      if ((prev.selectedIds?.has(id) ?? false) !== (next.selectedIds?.has(id) ?? false)) return false
    }
  }

  // remote drags comparison
  if (prev.remoteCardDrags !== next.remoteCardDrags) {
    if (!prev.remoteCardDrags || !next.remoteCardDrags) return false
    if (prev.remoteCardDrags.size !== next.remoteCardDrags.size) return false
    for (const [k, v] of prev.remoteCardDrags) {
      const nv = next.remoteCardDrags.get(k)
      if (!nv || nv.peerId !== v.peerId || nv.name !== v.name || nv.color !== v.color) return false
    }
  }

  // remote drop targets comparison
  if (prev.remoteDropTargets !== next.remoteDropTargets) {
    if (!prev.remoteDropTargets || !next.remoteDropTargets) return false
    if (prev.remoteDropTargets.length !== next.remoteDropTargets.length) return false
    for (let i = 0; i < prev.remoteDropTargets.length; i++) {
      const pt = prev.remoteDropTargets[i]
      const nt = next.remoteDropTargets[i]
      if (pt.peerId !== nt.peerId || pt.beforeCardId !== nt.beforeCardId || pt.name !== nt.name || pt.color !== nt.color) return false
    }
  }

  return true
}

const MemoColumnBody = React.memo(ColumnBody, (prev: ColumnBodyProps, next: ColumnBodyProps) =>
  prev.pointedAt === next.pointedAt && prev.nodeRef === next.nodeRef && areKanbanColumnPropsEqual(prev, next)
)

function KanbanColumn(props: KanbanColumnProps) {
  // useDroppable re-renders on every drag start and hover change, the body only when this column's look does
  const { setNodeRef, isOver } = useDroppable({ id: props.id })
  return <MemoColumnBody {...props} nodeRef={setNodeRef} pointedAt={isOver} />
}

export default React.memo(KanbanColumn, areKanbanColumnPropsEqual)
