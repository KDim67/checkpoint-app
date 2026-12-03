import React, { useState } from 'react'
import { Check, Calendar, Link2 } from 'lucide-react'
import { useAppStore } from '../../store/appStore'
import type { Item } from '../../../../shared/types'
import { PRIORITY_ICONS, PRIORITY_LABELS, PRIORITY_LEVELS } from '../../lib/priority'
import { formatDue, isOverdue as isDueOverdue } from '../../../../shared/dueDate'

interface BacklogRowProps {
  item: Item
  columns: Array<{ id: string; name: string }>
  visibleColumns: Record<string, boolean>
  columnOrder: string[]
  gridTemplateColumns: string
  isResizing?: boolean
  isSelected: boolean
  onSelectToggle: (id: string, e: React.MouseEvent) => void
  onRowDoubleClick: (id: string) => void
  onUpdateField: (id: string, patch: Partial<Item>) => void
}

export default function BacklogRow({
  item,
  columns,
  visibleColumns,
  columnOrder,
  gridTemplateColumns,
  isResizing = false,
  isSelected,
  onSelectToggle,
  onRowDoubleClick,
  onUpdateField
}: BacklogRowProps) {
  const [showStatusMenu, setShowStatusMenu] = useState(false)
  const [showPriorityMenu, setShowPriorityMenu] = useState(false)

  const handleStatusSelect = (statusId: string) => {
    onUpdateField(item.id, { status: statusId })
    setShowStatusMenu(false)
  }

  const handlePrioritySelect = (priorityNum: number) => {
    onUpdateField(item.id, { priority: priorityNum as Item['priority'] })
    setShowPriorityMenu(false)
  }

  // a day stays on time until it is over, a moment is late once it passes
  const isOverdue = item.due_at !== null && isDueOverdue(item.due_at) && item.status !== 'done'
  const dueDateStr = item.due_at !== null ? formatDue(item.due_at) : '-'
  const createdDateStr = new Date(item.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

  const relationsCount = (item as Item & { relations_count?: number }).relations_count ?? 0

  const renderCell = (colKey: string) => {
    switch (colKey) {
      case 'status':
        const currentColumn = columns.find(c => c.id === item.status)
        const statusLabel = currentColumn ? currentColumn.name : item.status

        return (
          <div
            key={colKey}
            style={{
              width: '100%',
              minWidth: 0,
              padding: '0 var(--space-3)',
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              boxSizing: 'border-box'
            }}
          >
            <button
              aria-expanded={showStatusMenu}
              aria-haspopup="menu"
              onClick={() => setShowStatusMenu(!showStatusMenu)}
              style={{
                background: 'var(--color-surface-offset)',
                border: '1px solid var(--color-balance)',
                color: 'var(--color-text-base)',
                borderRadius: '4px',
                padding: '2px 8px',
                fontSize: 'var(--text-2xs)',
                fontWeight: 'var(--weight-semibold)',
                cursor: 'pointer',
                textAlign: 'left',
                textTransform: 'uppercase',
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap'
              }}
            >
              {statusLabel}
            </button>

            {showStatusMenu && (
              <div style={{
                position: 'absolute',
                top: '100%',
                left: 'var(--space-3)',
                marginTop: '4px',
                background: 'var(--color-surface-elevated)',
                border: '1px solid var(--color-surface-offset)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-md)',
                zIndex: 100,
                minWidth: '120px',
                display: 'flex',
                flexDirection: 'column',
                padding: '4px 0'
              }}>
                {columns.map(col => (
                  <button
                    key={col.id}
                    onClick={() => handleStatusSelect(col.id)}
                    data-active={item.status === col.id || undefined}
                    className="backlog-row-option"
                    style={{
                      border: 'none',
                      color: 'var(--color-text-base)',
                      padding: 'var(--space-1-5) var(--space-3)',
                      fontSize: 'var(--text-xs)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between'
                    }}
                  >
                    <span>{col.name}</span>
                    {item.status === col.id && <Check size={10} className="text-accent" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        )

      case 'priority':
        return (
          <div
            key={colKey}
            style={{
              width: '100%',
              minWidth: 0,
              padding: '0 var(--space-3)',
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxSizing: 'border-box'
            }}
          >
            <button
              aria-expanded={showPriorityMenu}
              aria-haspopup="menu"
              onClick={() => setShowPriorityMenu(!showPriorityMenu)}
              title={`Priority: ${PRIORITY_LABELS[item.priority]}`}
              className="bg-clear hover-bg-offset"
              style={{
                border: '1px solid var(--color-surface-offset)',
                borderRadius: '4px',
                width: '24px',
                height: '24px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                padding: 0
              }}
            >
              {PRIORITY_ICONS[item.priority]}
            </button>

            {showPriorityMenu && (
              <div style={{
                position: 'absolute',
                top: '100%',
                left: '50%',
                transform: 'translateX(-50%)',
                marginTop: '4px',
                background: 'var(--color-surface-elevated)',
                border: '1px solid var(--color-surface-offset)',
                borderRadius: 'var(--radius-md)',
                boxShadow: 'var(--shadow-md)',
                zIndex: 100,
                minWidth: '100px',
                display: 'flex',
                flexDirection: 'column',
                padding: '4px 0'
              }}>
                {PRIORITY_LEVELS.map(p => (
                  <button
                    key={p}
                    onClick={() => handlePrioritySelect(p)}
                    data-active={item.priority === p || undefined}
                    className="backlog-row-option"
                    style={{
                      border: 'none',
                      color: 'var(--color-text-base)',
                      padding: 'var(--space-1-5) var(--space-3)',
                      fontSize: 'var(--text-xs)',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--space-2)'
                    }}
                  >
                    {PRIORITY_ICONS[p]}
                    <span>{PRIORITY_LABELS[p]}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )

      case 'title':
        return (
          <div
            key={colKey}
            style={{
              width: '100%',
              minWidth: 0,
              padding: '0 var(--space-3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 'var(--space-2)',
              overflow: 'hidden',
              boxSizing: 'border-box'
            }}
            className="backlog-title-cell"
          >
            <span
              onClick={() => onRowDoubleClick(item.id)}
              style={{
                color: 'var(--color-text-base)',
                fontWeight: 'var(--weight-semibold)',
                cursor: 'pointer',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                flex: 1
              }}
            >
              {item.title || 'Untitled Task'}
            </span>
            <button
              title="Start Pomodoro Focus Session"
              onClick={(e) => {
                e.stopPropagation()
                useAppStore.getState().setPreselectedTaskId(item.id)
                useAppStore.getState().setView('focus')
              }}
              className="backlog-play-btn bg-clear hover-bg-offset"
              style={{
                border: 'none',
                color: 'var(--color-secondary)',
                cursor: 'pointer',
                display: 'none',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '2px',
                borderRadius: '4px',
                transition: 'background var(--duration-fast)',
                flexShrink: 0
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="5 3 19 12 5 21 5 3"/>
              </svg>
            </button>
          </div>
        )

      case 'tags':
        return (
          <div
            key={colKey}
            style={{
              width: '100%',
              minWidth: 0,
              padding: '0 var(--space-3)',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              overflow: 'hidden',
              whiteSpace: 'nowrap',
              flexWrap: 'nowrap',
              boxSizing: 'border-box'
            }}
          >
            {item.tags?.map(t => (
              <span
                key={t.id}
                style={{
                  fontSize: 'var(--text-xs)',
                  fontWeight: 'var(--weight-semibold)',
                  color: t.color,
                  background: `${t.color}15`,
                  border: `1px solid ${t.color}25`,
                  padding: '1px 5px',
                  borderRadius: '4px',
                  whiteSpace: 'nowrap'
                }}
              >
                {t.name}
              </span>
            ))}
            {(!item.tags || item.tags.length === 0) && <span className="text-faint">-</span>}
          </div>
        )

      case 'due_date':
        return (
          <div
            key={colKey}
            style={{
              width: '100%',
              minWidth: 0,
              padding: '0 var(--space-3)',
              color: isOverdue ? 'var(--color-error)' : 'var(--color-text-muted)',
              fontSize: 'var(--text-xs)',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
              fontWeight: isOverdue ? 'var(--weight-semibold)' : 'var(--weight-normal)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              fontVariantNumeric: 'tabular-nums',
              boxSizing: 'border-box'
            }}
          >
            {item.due_at && <Calendar size={11} style={{ flexShrink: 0 }} aria-hidden="true" />}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dueDateStr}</span>
          </div>
        )

      case 'created_at':
        return (
          <div
            key={colKey}
            style={{
              width: '100%',
              minWidth: 0,
              padding: '0 var(--space-3)',
              color: 'var(--color-text-faint)',
              fontSize: 'var(--text-xs)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              fontVariantNumeric: 'tabular-nums',
              boxSizing: 'border-box'
            }}
          >
            {createdDateStr}
          </div>
        )

      case 'relations':
        return (
          <div
            key={colKey}
            style={{
              width: '100%',
              minWidth: 0,
              padding: '0 var(--space-3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxSizing: 'border-box'
            }}
          >
            {relationsCount > 0 ? (
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '2px',
                background: 'var(--color-surface-offset)',
                color: 'var(--color-text-muted)',
                borderRadius: '4px',
                padding: '2px 6px',
                fontSize: 'var(--text-2xs)',
                fontWeight: 'var(--weight-semibold)'
              }}>
                <Link2 size={10} /> {relationsCount}
              </span>
            ) : (
              <span className="text-faint">-</span>
            )}
          </div>
        )

      default:
        return null
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter') {
      e.preventDefault()
      onRowDoubleClick(item.id)
    } else if (e.key === ' ') {
      e.preventDefault()
      onSelectToggle(item.id, e as unknown as React.MouseEvent)
    }
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onDoubleClick={() => onRowDoubleClick(item.id)}
      onKeyDown={handleKeyDown}
      style={{
        display: 'grid',
        gridTemplateColumns,
        alignItems: 'center',
        height: '40px',
        width: '100%',
        borderBottom: '1px solid var(--color-surface-offset)',
        background: isSelected ? 'var(--color-primary-muted)' : 'transparent',
        fontSize: 'var(--text-xs)',
        transition: isResizing
          ? 'background var(--duration-fast)'
          : 'background var(--duration-fast), grid-template-columns 160ms cubic-bezier(0.2, 0.8, 0.2, 1)',
        overflow: 'visible',
      }}
      className="backlog-row-container"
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
          checked={isSelected}
          aria-label={`Select ${item.title || 'task'}`}
          onClick={e => e.stopPropagation()} // don't trigger the row's double click
          onChange={e => onSelectToggle(item.id, e as unknown as React.MouseEvent)}
          className="backlog-checkbox clickable"
        />
      </div>

      {columnOrder.map(colKey => {
        if (!visibleColumns[colKey]) return null
        return renderCell(colKey)
      })}
      <div aria-hidden="true" />
    </div>
  )
}
