import React, { useEffect, useMemo } from 'react'
import { useAppStore } from '../store/appStore'
import {
  DndContext,
  DragOverlay,
  MeasuringStrategy
} from '@dnd-kit/core'
import {
  SortableContext,
  horizontalListSortingStrategy,
  useSortable
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import KanbanColumn, { KANBAN_COMPOSE_EVENT } from './kanban/KanbanColumn'
import KanbanCard from './kanban/KanbanCard'
import CardDetailModal from './kanban/CardDetailModal'
import AddColumnModal from './kanban/AddColumnModal'
import type { Item } from '../../../shared/types'
import { Plus, KanbanSquare } from 'lucide-react'
import ConfirmDialog from './ui/ConfirmDialog'
import EmptyState from './ui/EmptyState'
import {
  sameCardDisplay,
  sameColumnConfig,
  type CardDisplay,
  type ColumnConfig,
  type ColumnSort
} from '../lib/boardConfig'
import ArchiveBin from './kanban/ArchiveBin'
import { getBoardBackgroundStyle } from './kanban/boardBackground'
import { useKanbanBoard } from './kanban/useKanbanBoard'
import KanbanSkeleton from './kanban/KanbanSkeleton'
import KanbanHeader from './kanban/KanbanHeader'
import KanbanFilterBar from './kanban/KanbanFilterBar'
import { canAimAtSlot } from './kanban/dropSlots'
import { useRemoteCardDrags } from '../lib/useRemoteCardDrags'
import Presence from './ui/Presence'
import BulkActionsBar from './backlog/BulkActionsBar'


// re-exported for existing importers, lib/boardConfig owns the shape
export type { ColumnConfig }

interface SortableColumnProps {
  col: ColumnConfig
  cards: Item[]
  onRename: (id: string, name: string, wipLimit: number | null, color?: string, colorMode?: 'header' | 'full') => void
  onDelete: (id: string) => void
  onCardClick: (id: string) => void
  onCardDelete: (id: string) => void
  onCardConvertToTask: (id: string) => void
  onAddCard: (colId: string, title: string) => Promise<boolean>
  onCardUpdate?: (id: string, patch: Partial<Item>) => Promise<void>
  onClearColumn?: (columnId: string) => void
  onArchiveColumn?: (columnId: string) => void
  isReadOnly?: boolean
  onToggleCollapse?: (columnId: string) => void
  onSetSort?: (columnId: string, sort: ColumnSort) => void
  cardDisplay?: CardDisplay
  /** index into cards, null for nowhere */
  dropSlot?: number | null
  /** dragged card's height, so the gap matches its footprint */
  dropHeight?: number
  /** remote peer drags for cards in this column */
  remoteCardDrags?: Map<string, { peerId: string; name: string; color: string }>
  /** remote drop indicators hovering over this column */
  remoteDropTargets?: Array<{ peerId: string; name: string; color: string; beforeCardId?: string }>
  selectedIds?: Set<string>
  onToggleCardSelect?: (id: string) => void
}

function areSortableColumnPropsEqual(prev: SortableColumnProps, next: SortableColumnProps) {
  if (prev.isReadOnly !== next.isReadOnly) return false
  // only the column under the pointer gets a slot, so a drag re-renders one column
  if (prev.dropSlot !== next.dropSlot || prev.dropHeight !== next.dropHeight) return false
  // whole-object compare: naming five fields missed collapsed, sort, description and cardDisplay
  if (!sameColumnConfig(prev.col, next.col)) return false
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

  // Compare remoteCardDrags
  if (prev.remoteCardDrags !== next.remoteCardDrags) {
    if (!prev.remoteCardDrags || !next.remoteCardDrags) return false
    if (prev.remoteCardDrags.size !== next.remoteCardDrags.size) return false
    for (const [k, v] of prev.remoteCardDrags) {
      const nv = next.remoteCardDrags.get(k)
      if (!nv || nv.peerId !== v.peerId || nv.name !== v.name || nv.color !== v.color) return false
    }
  }

  // Compare remoteDropTargets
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

const SortableColumn = React.memo(function SortableColumn({
  col,
  cards,
  onRename,
  onDelete,
  onCardClick,
  onCardDelete,
  onCardConvertToTask,
  onAddCard,
  onCardUpdate,
  onClearColumn,
  onArchiveColumn,
  isReadOnly = false,
  onToggleCollapse,
  onSetSort,
  cardDisplay,
  dropSlot = null,
  dropHeight,
  remoteCardDrags,
  remoteDropTargets,
  selectedIds,
  onToggleCardSelect
}: SortableColumnProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging
  } = useSortable({ id: `col::${col.id}`, disabled: isReadOnly })

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        transition,
        position: 'relative',
        zIndex: isDragging ? 20 : undefined,
        opacity: isDragging ? 0.85 : 1,
        height: '100%',
        minHeight: 0,
        flexShrink: 0
      }}
    >
      <KanbanColumn
        id={col.id}
        name={col.name}
        wipLimit={col.wipLimit}
        color={col.color}
        colorMode={col.colorMode}
        cards={cards}
        onRename={onRename}
        onDelete={onDelete}
        onCardClick={onCardClick}
        onCardDelete={onCardDelete}
        onCardConvertToTask={onCardConvertToTask}
        onAddCard={onAddCard}
        onCardUpdate={onCardUpdate}
        onClearColumn={onClearColumn}
        onArchiveColumn={onArchiveColumn}
        dragHandleProps={isReadOnly ? undefined : { ...attributes, ...listeners }}
        isReadOnly={isReadOnly}
        collapsed={col.collapsed}
        onToggleCollapse={onToggleCollapse}
        sort={col.sort}
        onSetSort={onSetSort}
        description={col.description}
        cardDisplay={cardDisplay}
        dropSlot={dropSlot}
        dropHeight={dropHeight}
        remoteCardDrags={remoteCardDrags}
        remoteDropTargets={remoteDropTargets}
        selectedIds={selectedIds}
        onToggleCardSelect={onToggleCardSelect}
      />
    </div>
  )
}, areSortableColumnPropsEqual)

export default function KanbanView() {
  const kanbanBoard = useKanbanBoard()
  const {
    cards, columns, swimlanesEnabled, cardDisplay, loading, handleToggleCollapse,
    handleSetColumnSort, showAddColModal, setShowAddColModal, activeCardId, setActiveCardId,
    activeDragCard, dropTarget, dragHeight, pendingDeleteColId, setPendingDeleteColId, boardBg,
    archivedColumns, showArchiveBin, closeArchiveBin, selectedArchived, setSelectedArchived,
    isReadOnlyMode, sensors, getCardsForColumn, collisionDetection, handleDragStart, handleDragOver,
    handleDragCancel, handleDragEnd, handleCreateColumnSubmit, handleRenameColumn,
    performDeleteColumn, handleDeleteColumn, handleClearColumnCards, handleArchiveColumn,
    handleUpdateCardDetails, handleCardDelete, handleCardConvertToTask, handleAddCardToColumn,
    handleRestoreColumn, handleDeleteColumnPermanently, handleRestoreCard, handleBulkDeleteArchived,
    handleBulkRestoreArchived, handleDeleteArchivedCard,
    allTags, selectedCardIds, toggleCardSelection, clearCardSelection,
    handleBulkUpdateStatus, handleBulkUpdatePriority, handleBulkAddTag,
    handleBulkArchiveSelected, handleBulkExportMarkdown
  } = kanbanBoard

  const selectedIdsSet = useMemo(() => new Set(selectedCardIds), [selectedCardIds])

  useEffect(() => {
    if (selectedCardIds.length === 0) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !activeCardId && !showAddColModal && !showArchiveBin && !pendingDeleteColId) {
        clearCardSelection()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedCardIds.length, activeCardId, showAddColModal, showArchiveBin, pendingDeleteColId, clearCardSelection])

  const remoteCardDrags = useRemoteCardDrags()

  /** New card from the palette opens the first column's box, where the title is typed */
  const pendingCreate = useAppStore(s => s.pendingCreate)
  const setPendingCreate = useAppStore(s => s.setPendingCreate)
  const firstColumnId = columns[0]?.id ?? null
  useEffect(() => {
    if (loading || pendingCreate !== 'card') return
    setPendingCreate(null)
    if (firstColumnId) window.dispatchEvent(new CustomEvent(KANBAN_COMPOSE_EVENT, { detail: { columnId: firstColumnId } }))
  }, [loading, pendingCreate, setPendingCreate, firstColumnId])

  if (loading) {
    return (
      <KanbanSkeleton />
    )
  }

  const columnSortableIds = columns.map(c => `col::${c.id}`)

  return (
    <div
      onDragOver={e => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault()
      }}
      onDrop={async e => {
        const files = Array.from(e.dataTransfer.files ?? [])
        const jsonFile = files.find(f => f.name.toLowerCase().endsWith('.json') || f.type === 'application/json')
        if (jsonFile) {
          e.preventDefault()
          const text = await jsonFile.text()
          void kanbanBoard.handleImportBoard(text)
        }
      }}
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        background: getBoardBackgroundStyle(boardBg),
        position: 'relative',
        overflow: 'hidden'
      }}
    >
      <KanbanHeader kanbanBoard={kanbanBoard} />

      <KanbanFilterBar kanbanBoard={kanbanBoard} />

      {columns.length === 0 ? (
        <div className="flex-1">
          <EmptyState
            icon={<KanbanSquare size={48} />}
            title="No Columns Defined"
            description="Your Kanban board needs columns to structure your workflow tasks."
            actionLabel="Add Columns"
            onActionClick={() => setShowAddColModal(true)}
          />
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={collisionDetection}
          measuring={{
            droppable: {
              strategy: MeasuringStrategy.WhileDragging
            }
          }}
          onDragStart={handleDragStart}
          onDragOver={handleDragOver}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          {/* column reordering */}
          <SortableContext items={columnSortableIds} strategy={horizontalListSortingStrategy}>
            <div style={{
              flex: 1,
              padding: 'var(--space-5) var(--space-6)',
              display: 'flex',
              gap: 'var(--space-4)',
              overflowX: 'auto',
              overflowY: 'hidden',
              alignItems: 'stretch',
              minHeight: 0
            }}>
              {columns.map(col => {
                const colCards = getCardsForColumn(col.id)
                // gap only for cards from elsewhere, dnd-kit already parts the list within a column
                const foreign = activeDragCard !== null && activeDragCard.status !== col.id
                // a self-sorting column would move the card out of the gap, so highlight only
                const aimable = canAimAtSlot(col, swimlanesEnabled)
                const slot = foreign && aimable && dropTarget?.column === col.id
                  ? (dropTarget.before === null
                      ? colCards.length
                      : colCards.findIndex(c => c.id === dropTarget.before))
                  : -1

                let colRemoteDrags: Map<string, { peerId: string; name: string; color: string }> | undefined
                for (const card of colCards) {
                  const d = remoteCardDrags.get(card.id)
                  if (d) {
                    if (!colRemoteDrags) colRemoteDrags = new Map()
                    colRemoteDrags.set(card.id, { peerId: d.peerId, name: d.name, color: d.color })
                  }
                }

                let colDropTargets: Array<{ peerId: string; name: string; color: string; beforeCardId?: string }> | undefined
                for (const drag of remoteCardDrags.values()) {
                  if (drag.columnId === col.id) {
                    if (!colDropTargets) colDropTargets = []
                    colDropTargets.push({
                      peerId: drag.peerId,
                      name: drag.name,
                      color: drag.color,
                      beforeCardId: drag.overCardId
                    })
                  }
                }

                return (
                <SortableColumn
                  key={col.id}
                  col={col}
                  cards={colCards}
                  dropSlot={slot === -1 ? null : slot}
                  // only the aimed column gets the height, or lifting a card redraws every column
                  dropHeight={slot === -1 ? 0 : dragHeight}
                  remoteCardDrags={colRemoteDrags}
                  remoteDropTargets={colDropTargets}
                  onRename={handleRenameColumn}
                  onDelete={handleDeleteColumn}
                  onCardClick={setActiveCardId}
                  onCardDelete={handleCardDelete}
                  onCardConvertToTask={handleCardConvertToTask}
                  onAddCard={handleAddCardToColumn}
                  onCardUpdate={handleUpdateCardDetails}
                  onClearColumn={handleClearColumnCards}
                  onArchiveColumn={handleArchiveColumn}
                  isReadOnly={isReadOnlyMode}
                  onToggleCollapse={handleToggleCollapse}
                  onSetSort={handleSetColumnSort}
                  cardDisplay={cardDisplay}
                  selectedIds={isReadOnlyMode ? undefined : selectedIdsSet}
                  onToggleCardSelect={isReadOnlyMode ? undefined : toggleCardSelection}
                />
                )
              })}

              {!isReadOnlyMode && (
                <button
                  onClick={() => setShowAddColModal(true)}
                  className="kanban-view-add-column"
                  style={{
                    width: '280px',
                    minWidth: '260px',
                    flexShrink: 0,
                    height: '100%',
                    borderRadius: 'var(--radius-lg)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 'var(--space-2)',
                    fontSize: 'var(--text-sm)',
                    fontWeight: 'var(--weight-medium)',
                    transition: 'border-color 150ms ease, color 150ms ease, background 150ms ease'
                  }}
                >
                  <Plus size={20} strokeWidth={1.5} />
                  Add Column
                </button>
              )}
            </div>
          </SortableContext>

          <DragOverlay dropAnimation={null}>
            {activeDragCard ? (
              <div style={{ width: '280px', pointerEvents: 'none' }}>
                <KanbanCard
                  card={activeDragCard}
                  onClick={() => {}}
                  onDelete={() => {}}
                  onConvertToTask={() => {}}
                  isOverlay
                />
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}

      <Presence show={showArchiveBin}>
      {showArchiveBin && (
        <ArchiveBin
          archivedColumns={archivedColumns}
          cards={cards}
          selectedIds={selectedArchived}
          setSelected={setSelectedArchived}
          onClose={closeArchiveBin}
          onRestoreColumn={handleRestoreColumn}
          onDeleteColumn={handleDeleteColumnPermanently}
          onRestoreCard={handleRestoreCard}
          onDeleteCard={handleDeleteArchivedCard}
          onBulkRestore={handleBulkRestoreArchived}
          onBulkDelete={handleBulkDeleteArchived}
        />
      )}
      </Presence>


      <Presence show={!!activeCardId}>
      {activeCardId && (
        <CardDetailModal
          cardId={activeCardId}
          initialCard={cards.find(c => c.id === activeCardId)}
          columns={columns}
          onClose={() => setActiveCardId(null)}
          onUpdate={handleUpdateCardDetails}
          cardDisplay={cardDisplay}
          isReadOnly={isReadOnlyMode}
        />
      )}
      </Presence>

      <Presence show={showAddColModal}>
      {showAddColModal && (
        <AddColumnModal
          onClose={() => setShowAddColModal(false)}
          onSubmit={handleCreateColumnSubmit}
          existingNames={columns.map(c => c.name)}
        />
      )}
      </Presence>

      <ConfirmDialog
        isOpen={pendingDeleteColId !== null}
        title="Confirm Column Deletion"
        message="Are you sure you want to delete this column? Any cards inside this column will be moved to the open backlog."
        confirmText="Delete Column"
        cancelText="Cancel"
        isDestructive={true}
        onConfirm={() => pendingDeleteColId && performDeleteColumn(pendingDeleteColId)}
        onCancel={() => setPendingDeleteColId(null)}
      />

      {!isReadOnlyMode && selectedCardIds.length > 0 && (
        <BulkActionsBar
          selectedItems={cards.filter(c => selectedIdsSet.has(c.id))}
          columns={columns}
          allTags={allTags}
          onClearSelection={clearCardSelection}
          onBulkUpdateStatus={handleBulkUpdateStatus}
          onBulkUpdatePriority={handleBulkUpdatePriority}
          onBulkAddTag={handleBulkAddTag}
          onBulkDelete={handleBulkArchiveSelected}
          onExportMarkdown={handleBulkExportMarkdown}
        />
      )}
    </div>
  )
}
