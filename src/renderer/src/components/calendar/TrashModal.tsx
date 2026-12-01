import React from 'react'
import { RotateCcw, Trash2, X } from 'lucide-react'
import ModalShell from '../ui/ModalShell'
import type { TrashedCalendarEntry } from '../../../../shared/calendar'
import { isAllDay } from '../../../../shared/dueDate'

interface Props {
  items: TrashedCalendarEntry[]
  onRestore: (id: string) => Promise<void>
  onPurge: (id: string) => Promise<void>
  onEmpty: () => Promise<void>
  onClose: () => void
}

function formatDue(dueAt: number | null): string {
  if (!dueAt) return 'No due date'
  if (isAllDay(dueAt)) {
    return new Date(dueAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  }
  return new Date(dueAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

/** Trash / Bin modal where soft-deleted calendar items can be restored or permanently purged */
export default function TrashModal({ items, onRestore, onPurge, onEmpty, onClose }: Props): React.JSX.Element {
  return (
    <ModalShell label="Calendar Trash" onClose={onClose} width="min(520px, 92vw)">
      <div className="cal-modal-head">
        <div className="row-6px" style={{ alignItems: 'center' }}>
          <Trash2 size={16} aria-hidden="true" />
          <h2>Trash ({items.length})</h2>
        </div>
        <div className="row-6px">
          {items.length > 0 && (
            <button type="button" className="btn-ghost" onClick={() => void onEmpty()}>
              Empty bin
            </button>
          )}
          <button type="button" className="btn-ghost" aria-label="Close" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="cal-modal-body" style={{ maxHeight: '60vh', overflowY: 'auto' }}>
        {items.length === 0 ? (
          <p className="text-sub" style={{ padding: '16px 0' }}>
            Trash is empty. Deleted tasks and events appear here so you can restore or permanently purge them.
          </p>
        ) : (
          <ul className="cal-trash-list">
            {items.map(item => (
              <li key={item.id} className="cal-trash-row">
                <div className="cal-trash-info">
                  <div className="cal-trash-title">{item.title || 'Untitled'}</div>
                  <div className="cal-trash-meta">
                    <span>{formatDue(item.dueAt)}</span>
                    <span>·</span>
                    <span>Deleted {new Date(item.deletedAt).toLocaleDateString()}</span>
                  </div>
                </div>
                <div className="row-4px">
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => void onRestore(item.id)}
                    title="Restore to calendar"
                  >
                    <span className="row-4px"><RotateCcw size={12} aria-hidden="true" />Restore</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ color: 'var(--color-error)' }}
                    onClick={() => void onPurge(item.id)}
                    title="Delete forever"
                    aria-label={`Delete ${item.title} forever`}
                  >
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </ModalShell>
  )
}
