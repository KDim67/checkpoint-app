// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DndContext, PointerSensor, useSensor, useSensors, type ClientRect, type DroppableContainer } from '@dnd-kit/core'
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import KanbanColumn from '../src/renderer/src/components/kanban/KanbanColumn'
import { columnCollisionDetection } from '../src/renderer/src/components/kanban/useBoardDrag'
import { ConfirmProvider } from '../src/renderer/src/components/ui/ConfirmDialog'
import type { ColumnConfig } from '../src/renderer/src/lib/boardConfig'

const COLUMNS: ColumnConfig[] = [
  { id: 'backlog', name: 'Backlog', wipLimit: null },
  { id: 'open', name: 'To Do', wipLimit: null },
  { id: 'done', name: 'Done', wipLimit: null }
]

const noop = (): void => {}

function makeRect(left: number, top: number, width: number, height: number): ClientRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height
  }
}

function makeContainer(id: string, rect: ClientRect): DroppableContainer {
  return {
    id,
    key: id,
    disabled: false,
    node: { current: null },
    rect: { current: rect },
    data: { current: undefined }
  }
}

function TestBoard({ onDragEnd }: { onDragEnd: (activeId: string, overId: string | null) => void }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }))
  return (
    <ConfirmProvider>
      <DndContext
        sensors={sensors}
        collisionDetection={columnCollisionDetection}
        onDragEnd={event => onDragEnd(String(event.active.id), event.over ? String(event.over.id) : null)}
      >
        <SortableContext items={COLUMNS.map(c => `col::${c.id}`)} strategy={horizontalListSortingStrategy}>
          <div style={{ display: 'flex' }}>
            {COLUMNS.map(col => (
              <SortableTestColumn key={col.id} col={col} />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </ConfirmProvider>
  )
}

function SortableTestColumn({ col }: { col: ColumnConfig }) {
  const { attributes, listeners, setNodeRef } = useSortable({ id: `col::${col.id}` })
  return (
    <div ref={setNodeRef} data-sortable-col={col.id}>
      <KanbanColumn
        id={col.id}
        name={col.name}
        wipLimit={col.wipLimit}
        cards={[]}
        onRename={noop}
        onDelete={noop}
        onCardClick={noop}
        onCardDelete={noop}
        onCardConvertToTask={noop}
        dragHandleProps={{ ...attributes, ...listeners }}
      />
    </div>
  )
}

let rectSpy: ReturnType<typeof vi.spyOn> | null = null

beforeEach(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const colId = this.getAttribute('data-sortable-col') ?? this.id.replace(/^kanban-col-/, '')
    const idx = COLUMNS.findIndex(c => c.id === colId)
    if (idx === -1) return new DOMRect(0, 0, 100, 32)
    return new DOMRect(idx * 320, 0, 300, 600)
  })
})

afterEach(() => {
  rectSpy?.mockRestore()
  rectSpy = null
  cleanup()
})

describe('Kanban column dragging', () => {
  it('targets outer col:: sortables even when inner droppables and cards share the same rect', () => {
    const backlogRect = makeRect(0, 0, 300, 600)
    const openRect = makeRect(320, 0, 300, 600)
    const doneRect = makeRect(640, 0, 300, 600)
    const containers = [
      // React mounts child effects before parent effects, so inner droppables and cards register first
      makeContainer('backlog', backlogRect),
      makeContainer('card-1', openRect),
      makeContainer('open', openRect),
      makeContainer('done', doneRect),
      makeContainer('col::backlog', backlogRect),
      makeContainer('col::open', openRect),
      makeContainer('col::done', doneRect)
    ]

    const collisions = columnCollisionDetection({
      active: {
        id: 'col::backlog',
        data: { current: undefined },
        rect: { current: { initial: backlogRect, translated: openRect } }
      },
      collisionRect: openRect,
      droppableContainers: containers,
      droppableRects: new Map(containers.map(c => [c.id, c.rect.current as ClientRect])),
      pointerCoordinates: { x: 470, y: 20 }
    })

    expect(collisions[0]?.id).toBe('col::open')
  })

  it('reorders when dragging a column by its title and keeps double-click rename working', async () => {
    const onDragEnd = vi.fn()
    render(<TestBoard onDragEnd={onDragEnd} />)

    const todoTitle = screen.getByRole('heading', { name: 'To Do' })
    fireEvent.pointerDown(todoTitle, { isPrimary: true, button: 0, clientX: 380, clientY: 20 })
    // First move past 8px activates PointerSensor; second move drags onto the Done column.
    fireEvent.pointerMove(document, { isPrimary: true, button: 0, clientX: 400, clientY: 20 })
    fireEvent.pointerMove(document, { isPrimary: true, button: 0, clientX: 760, clientY: 20 })
    await act(async () => {
      fireEvent.pointerUp(document, { isPrimary: true, button: 0, clientX: 760, clientY: 20 })
    })

    expect(onDragEnd).toHaveBeenCalledWith('col::open', 'col::done')

    fireEvent.doubleClick(todoTitle)
    expect(screen.getByPlaceholderText('Column Name')).toBeTruthy()
  })
})
