import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  Search,
  Trash2,
  Star,
  Copy,
  Plus,
  Edit2,
  Check,
  Clipboard,
  Info,
  Send,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  X
} from 'lucide-react'
import type { ClipboardItem } from '../../../shared/types'
import ConfirmDialog from './ui/ConfirmDialog'
import { useToast, useFailureReport } from './ui/Toast'
import { COPIED_FEEDBACK_MS } from '../lib/timings'
import { useVisibleInterval } from '../lib/useVisibleInterval'
import * as clipboardApi from '../data/clipboard'
import * as appApi from '../data/app'
import { SkeletonBlocks } from './ui/Skeleton'

// keep in sync with the DELETE ... LIMIT in db/clipboard.ts
const HISTORY_LIMIT = 200

// classified so the list scans at a glance and can offer per-type actions
type ContentKind = 'link' | 'email' | 'color' | 'number' | 'code' | 'text'

interface ContentMeta {
  kind: ContentKind
  label: string
  accent: string // strip accent; for colors, the colour itself
}

function looksLikeCode(text: string): boolean {
  if (/\n/.test(text) && /[{}();=]|=>|:\s|<\/?[a-z]/i.test(text)) return true
  if (/^\s*(function|const|let|var|import|export|class|def|public|private|return|#include|SELECT |<[a-z!/])/m.test(text)) return true
  const lines = text.split('\n')
  return lines.length > 2 && lines.some(l => /^\s{2,}\S/.test(l))
}

function analyzeContent(raw: string): ContentMeta {
  const text = raw.trim()
  if (/^(https?:\/\/|www\.)\S+$/i.test(text) && !/\s/.test(text)) {
    return { kind: 'link', label: 'Link', accent: '#3b82f6' }
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
    return { kind: 'email', label: 'Email', accent: '#8b5cf6' }
  }
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text)) {
    return { kind: 'color', label: 'Color', accent: text }
  }
  if (text.length <= 24 && /^[-+]?\$?\d[\d,\s]*(\.\d+)?%?$/.test(text)) {
    return { kind: 'number', label: 'Number', accent: '#f59e0b' }
  }
  if (looksLikeCode(text)) {
    return { kind: 'code', label: 'Code', accent: '#22c55e' }
  }
  return { kind: 'text', label: 'Text', accent: 'var(--color-text-faint)' }
}

function normalizeUrl(text: string): string {
  const t = text.trim()
  return /^https?:\/\//i.test(t) ? t : `https://${t}`
}

const countLines = (text: string): number => text.split('\n').length

export default function ClipboardView() {
  const { toast } = useToast()
  const report = useFailureReport()
  const [history, setHistory] = useState<ClipboardItem[]>([])
  const [loading, setLoading] = useState(true)
  const [searchHistory, setSearchHistory] = useState('')
  const [kindFilter, setKindFilter] = useState<ContentKind | 'all'>('all')
  const [searchSnippets, setSearchSnippets] = useState('')
  const historySearchRef = useRef<HTMLInputElement>(null)

  const [newLabel, setNewLabel] = useState('')
  const [newContent, setNewContent] = useState('')
  const [isAdding, setIsAdding] = useState(false)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editLabelText, setEditLabelText] = useState('')

  const [copiedId, setCopiedId] = useState<string | null>(null)

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())

  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false)

  const loadHistory = useCallback(async () => {
    try {
      const data = await clipboardApi.getHistory()
      setHistory(data)
    } catch (err) {
      report('load the clipboard history', err)
    } finally {
      setLoading(false)
    }
  }, [report])

  useEffect(() => {
    loadHistory()
    // instant refresh when the watcher captures
    return clipboardApi.onHistoryChanged(loadHistory)
  }, [loadHistory])

  // backup poll paused when hidden
  useVisibleInterval(loadHistory, 30000)

  // Press "/" to jump straight to history search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return
      e.preventDefault()
      historySearchRef.current?.focus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const handleTogglePin = async (id: string, isPinned: boolean) => {
    try {
      await clipboardApi.togglePin(id, !isPinned)
      loadHistory()
    } catch (err) {
      report('change the pin', err)
    }
  }

  const handleStartEditLabel = (id: string, currentLabel: string | null, content: string) => {
    setEditingId(id)
    setEditLabelText(currentLabel || content.slice(0, 20))
  }

  const handleSaveLabel = async (id: string) => {
    try {
      await clipboardApi.updateLabel(id, editLabelText.trim() || null)
      setEditingId(null)
      loadHistory()
    } catch (err) {
      report('save the label', err)
    }
  }

  const handleDeleteItem = async (id: string) => {
    try {
      const targetItem = history.find(item => item.id === id)
      if (!targetItem) return

      await clipboardApi.deleteItem(id)
      loadHistory()

      toast('Clipboard item deleted.', {
        action: {
          label: 'Undo',
          onClick: async () => {
            try {
              await clipboardApi.restoreItem(
                targetItem.content,
                targetItem.is_pinned === 1,
                targetItem.label
              )
              loadHistory()
              toast('Clipboard item restored.')
            } catch (err) {
              report('bring the item back', err)
            }
          }
        }
      })
    } catch (err) {
      report('delete the item', err)
    }
  }

  const handleClearHistory = () => setIsClearConfirmOpen(true)

  const performClearHistory = async () => {
    setIsClearConfirmOpen(false)
    try {
      await clipboardApi.clearHistory()
      loadHistory()
    } catch (err) {
      report('clear the history', err)
    }
  }

  const handleCopyOnly = async (id: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content)
      setCopiedId(id)
      setTimeout(() => setCopiedId(prev => (prev === id ? null : prev)), COPIED_FEEDBACK_MS)
    } catch (err) {
      report('copy it', err)
    }
  }

  // quick-paste flow from the hotkey panel
  const handleCopyAndClose = async (content: string) => {
    try {
      await clipboardApi.paste(content)
    } catch (err) {
      report('copy it', err)
    }
  }

  const handleOpenLink = async (content: string) => {
    try {
      await appApi.openExternal(normalizeUrl(content))
    } catch (err) {
      report('open the link', err)
    }
  }

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // saving a snippet mustn't clobber the OS clipboard
  const handleCreateSnippet = async (e: React.FormEvent) => {
    e.preventDefault()
    const contentTrimmed = newContent.trim()
    if (!contentTrimmed) return

    try {
      await clipboardApi.createSnippet(contentTrimmed, newLabel.trim() || null)
      setNewLabel('')
      setNewContent('')
      setIsAdding(false)
      loadHistory()
      toast('Snippet saved.', { type: 'success' })
    } catch (err) {
      console.error('Failed to create snippet:', err)
      toast('Failed to save snippet.', { type: 'error' })
    }
  }

  const formatTime = (ts: number) => {
    const diffMs = Date.now() - ts
    if (diffMs < 60000) return 'Just now'
    const diffMins = Math.floor(diffMs / 60000)
    if (diffMins < 60) return `${diffMins}m ago`
    const diffHours = Math.floor(diffMins / 60)
    if (diffHours < 24) return `${diffHours}h ago`
    return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  }

  const pinnedItems = useMemo(() => history.filter(item => item.is_pinned === 1), [history])
  const unpinnedItems = useMemo(() => history.filter(item => item.is_pinned === 0), [history])

  const kindCounts = useMemo(() => {
    const counts: Partial<Record<ContentKind, number>> = {}
    for (const item of unpinnedItems) {
      const k = analyzeContent(item.content).kind
      counts[k] = (counts[k] ?? 0) + 1
    }
    return counts
  }, [unpinnedItems])

  const filteredHistory = useMemo(() => {
    const q = searchHistory.toLowerCase()
    return unpinnedItems.filter(item => {
      if (kindFilter !== 'all' && analyzeContent(item.content).kind !== kindFilter) return false
      return item.content.toLowerCase().includes(q)
    })
  }, [unpinnedItems, searchHistory, kindFilter])

  const filteredSnippets = useMemo(() => {
    const q = searchSnippets.toLowerCase()
    return pinnedItems.filter(item =>
      (item.label?.toLowerCase().includes(q) ?? false) || item.content.toLowerCase().includes(q)
    )
  }, [pinnedItems, searchSnippets])

  const renderCard = (item: ClipboardItem, variant: 'history' | 'snippet') => {
    const isCopied = copiedId === item.id
    const isEditing = editingId === item.id
    const isExpanded = expandedIds.has(item.id)
    const meta = analyzeContent(item.content)
    const codeMode = meta.kind === 'code'
    const lineCount = countLines(item.content)
    const isLong = lineCount > 6 || item.content.length > 400
    const isSnippet = variant === 'snippet'
    const accentIsColor = meta.kind === 'color'
    const badgeBg = accentIsColor || meta.kind === 'text'
      ? 'var(--color-surface-2)'
      : `color-mix(in srgb, ${meta.accent} 14%, transparent)`

    return (
      <div
        key={item.id}
        className="clipboard-view-card"
        data-copied={isCopied ? 'true' : undefined}
      >
        <div style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: '3px', background: meta.accent }} />

        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', padding: 'var(--space-3) var(--space-3) var(--space-3) calc(var(--space-3) + 3px)' }}>
          <div className="row-between-gap">
            {/* snippet label, or type badge + time for history */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0, flex: 1 }}>
              {isSnippet && isEditing ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flex: 1 }}>
                  <input
                    autoFocus
                    value={editLabelText}
                    onChange={e => setEditLabelText(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') handleSaveLabel(item.id)
                      if (e.key === 'Escape') setEditingId(null)
                    }}
                    style={{
                      background: 'var(--color-surface-1)',
                      border: '1px solid var(--color-secondary)',
                      color: 'var(--color-text-base)',
                      fontSize: 'var(--text-xs)',
                      borderRadius: '4px',
                      padding: '2px 6px',
                      flex: 1,
                      minWidth: 0
                    }}
                  />
                  <button type="button" onClick={() => handleSaveLabel(item.id)} className="btn-icon" style={{ width: '20px', height: '20px' }} title="Save label" aria-label="Save label">
                    <Check size={11} color="var(--color-success)" aria-hidden="true" />
                  </button>
                </div>
              ) : isSnippet ? (
                <div
                  style={{ display: 'flex', alignItems: 'center', gap: '6px', cursor: 'text', minWidth: 0, flex: 1 }}
                  onDoubleClick={() => handleStartEditLabel(item.id, item.label, item.content)}
                  title="Double-click to rename"
                >
                  <span style={{
                    fontSize: 'var(--text-xs)',
                    fontWeight: 'var(--weight-semibold)',
                    color: 'var(--color-text-base)',
                    textOverflow: 'ellipsis',
                    overflow: 'hidden',
                    whiteSpace: 'nowrap'
                  }}>
                    {item.label || <em style={{ color: 'var(--color-text-faint)', fontWeight: 'var(--weight-regular)' }}>Untitled snippet</em>}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStartEditLabel(item.id, item.label, item.content)}
                    style={{ background: 'transparent', border: 'none', color: 'var(--color-text-faint)', cursor: 'pointer', padding: 0, display: 'flex', flexShrink: 0 }}
                    title="Rename"
                    aria-label="Rename snippet"
                  >
                    <Edit2 size={10} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <>
                  {accentIsColor && (
                    <span style={{ width: '12px', height: '12px', borderRadius: '3px', background: meta.accent, border: '1px solid var(--color-surface-offset)', flexShrink: 0 }} aria-hidden="true" />
                  )}
                  <span
                    className="clipboard-kind-badge"
                    style={{
                      color: accentIsColor || meta.kind === 'text' ? 'var(--color-text-muted)' : meta.accent,
                      background: badgeBg
                    }}
                  >
                    {meta.label}
                  </span>
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                    {formatTime(item.created_at)}
                  </span>
                </>
              )}
            </div>

            <div style={{ display: 'flex', gap: '2px', flexShrink: 0 }}>
              {meta.kind === 'link' && (
                <button
                  type="button"
                  onClick={() => handleOpenLink(item.content)}
                  className="btn-icon"
                  style={{ width: '24px', height: '24px', color: 'var(--color-info, #3b82f6)' }}
                  title="Open link in browser"
                  aria-label="Open link in browser"
                >
                  <ExternalLink size={12} aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => handleTogglePin(item.id, isSnippet)}
                className="btn-icon"
                style={{ width: '24px', height: '24px', color: isSnippet ? 'var(--color-secondary)' : 'var(--color-text-faint)' }}
                title={isSnippet ? 'Unpin snippet' : 'Pin as snippet'}
                aria-label={isSnippet ? 'Unpin snippet' : 'Pin as snippet'}
              >
                <Star size={12} fill={isSnippet ? 'var(--color-secondary)' : 'none'} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleCopyOnly(item.id, item.content)}
                className="btn-icon"
                style={{ width: '24px', height: '24px', color: isCopied ? 'var(--color-success)' : 'var(--color-text-muted)' }}
                title={isCopied ? 'Copied!' : 'Copy to clipboard'}
                aria-label={isCopied ? 'Copied to clipboard' : 'Copy to clipboard'}
              >
                {isCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              </button>
              <button
                type="button"
                onClick={() => handleCopyAndClose(item.content)}
                className="btn-icon"
                style={{ width: '24px', height: '24px', color: 'var(--color-primary)' }}
                title="Paste & hide window"
                aria-label="Paste and hide window"
              >
                <Send size={12} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => handleDeleteItem(item.id)}
                className="btn-icon"
                style={{ width: '24px', height: '24px', color: 'var(--color-error)' }}
                title={isSnippet ? 'Delete snippet' : 'Delete entry'}
                aria-label={isSnippet ? 'Delete snippet' : 'Delete entry'}
              >
                <Trash2 size={12} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* click to copy */}
          <pre
            onClick={() => {
              if ((window.getSelection()?.toString() ?? '').length > 0) return
              handleCopyOnly(item.id, item.content)
            }}
            title="Click to copy"
            style={{
              margin: 0,
              padding: codeMode ? 'var(--space-2)' : '2px 0',
              background: codeMode ? 'var(--color-surface-2)' : 'transparent',
              border: codeMode ? '1px solid var(--color-surface-offset)' : 'none',
              borderRadius: codeMode ? 'var(--radius-sm)' : 0,
              fontSize: 'var(--text-xs)',
              fontFamily: codeMode ? 'var(--font-mono)' : 'inherit',
              color: isSnippet ? 'var(--color-text-muted)' : 'var(--color-text-base)',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              overflow: isExpanded ? 'auto' : 'hidden',
              maxHeight: isExpanded ? '340px' : '130px',
              display: isExpanded ? 'block' : '-webkit-box',
              WebkitLineClamp: isExpanded ? 'unset' : 6,
              WebkitBoxOrient: 'vertical',
              lineHeight: 1.45,
              cursor: 'pointer'
            }}
          >
            {item.content}
          </pre>

          <div className="row-between-gap">
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-faint)', whiteSpace: 'nowrap' }}>
              {item.content.length.toLocaleString()} chars{lineCount > 1 ? ` · ${lineCount} lines` : ''}
            </span>
            {isLong && (
              <button
                onClick={() => toggleExpand(item.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '3px',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--color-primary)',
                  fontSize: 'var(--text-xs)',
                  fontWeight: 'var(--weight-semibold)',
                  cursor: 'pointer',
                  padding: 0
                }}
              >
                {isExpanded ? <>Show less <ChevronUp size={11} /></> : <>Show more <ChevronDown size={11} /></>}
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  const searchInputStyle: React.CSSProperties = {
    width: '100%',
    background: 'var(--color-surface-2)',
    border: '1px solid var(--color-surface-offset)',
    color: 'var(--color-text-base)',
    borderRadius: 'var(--radius-md)',
    padding: 'var(--space-2) var(--space-3) var(--space-2) var(--space-8)',
    fontSize: 'var(--text-sm)',
    boxSizing: 'border-box'
  }

  return (
    <div className="clipboard-root">

      {/* left: unpinned history */}
      <div className="clipboard-pane clipboard-pane--history">
        <div className="clipboard-pane-head">
          <div className="row-between">
            <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--weight-semibold)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)', margin: 0 }}>
              <Clipboard size={17} color="var(--color-secondary)" aria-hidden="true" />
              Clipboard History
              <span className="clipboard-count-pill">
                {unpinnedItems.length}/{HISTORY_LIMIT}
              </span>
            </h2>
            {unpinnedItems.length > 0 && (
              <button
                type="button"
                onClick={handleClearHistory}
                className="bg-clear hover-bg-error-muted"
                style={{
                  fontSize: 'var(--text-xs)',
                  color: 'var(--color-error)',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-1)',
                  padding: '4px 8px',
                  borderRadius: 'var(--radius-sm)'
                }}
              >
                <Trash2 size={12} aria-hidden="true" />
                Clear Unpinned
              </button>
            )}
          </div>

          <div className="row-relative">
            <Search size={14} className="input-icon" aria-hidden="true" />
            <input
              ref={historySearchRef}
              type="text"
              placeholder="Search history… (press /)"
              aria-label="Search clipboard history"
              value={searchHistory}
              onChange={e => setSearchHistory(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') setSearchHistory('') }}
              style={searchInputStyle}
            />
            {searchHistory && (
              <button
                type="button"
                onClick={() => setSearchHistory('')}
                className="btn-icon"
                style={{ position: 'absolute', right: '6px', width: '22px', height: '22px', color: 'var(--color-text-faint)' }}
                title="Clear search"
                aria-label="Clear history search"
              >
                <X size={13} aria-hidden="true" />
              </button>
            )}
          </div>

          {unpinnedItems.length > 0 && (
            <div className="clipboard-filter-row" role="group" aria-label="Filter clipboard by type">
              {([
                { id: 'all', label: 'All' },
                { id: 'code', label: 'Code' },
                { id: 'link', label: 'Links' },
                { id: 'color', label: 'Colors' },
                { id: 'email', label: 'Email' },
                { id: 'text', label: 'Text' }
              ] as const)
                .filter(opt => opt.id === 'all' || (kindCounts[opt.id] ?? 0) > 0 || kindFilter === opt.id)
                .map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    className="clipboard-filter-pill"
                    aria-pressed={kindFilter === opt.id}
                    onClick={() => setKindFilter(opt.id)}
                  >
                    <span>{opt.label}</span>
                    {opt.id !== 'all' && (kindCounts[opt.id] ?? 0) > 0 && (
                      <span style={{ opacity: 0.75, fontVariantNumeric: 'tabular-nums' }}>{kindCounts[opt.id]}</span>
                    )}
                  </button>
                ))}
            </div>
          )}
        </div>

        <div style={{ flex: 1, overflow: 'auto', padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {loading ? (
            <SkeletonBlocks label="Loading the clipboard history" count={5} height="4.5rem" />
          ) : filteredHistory.length === 0 ? (
            <div className="clipboard-empty">
              <Clipboard size={30} style={{ color: 'var(--color-text-faint)' }} aria-hidden="true" />
              <div>
                <p style={{ margin: '0 0 4px 0', fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-semibold)', color: 'var(--color-text-base)' }}>
                  {searchHistory || kindFilter !== 'all' ? 'No matches' : 'No history yet'}
                </p>
                <p style={{ margin: 0, fontSize: 'var(--text-xs)', maxWidth: '240px' }}>
                  {searchHistory || kindFilter !== 'all'
                    ? 'Try a different search term or reset the type filter.'
                    : 'Anything you copy will appear here automatically.'}
                </p>
              </div>
              {kindFilter !== 'all' && (
                <button type="button" className="btn-secondary" onClick={() => setKindFilter('all')}>
                  Show all types
                </button>
              )}
            </div>
          ) : (
            filteredHistory.map(item => renderCard(item, 'history'))
          )}
        </div>
      </div>

      {/* right: pinned snippets */}
      <div className="clipboard-pane clipboard-pane--snippets">

        <div className="clipboard-pane-head">
          <div className="row-between">
            <h2 style={{ fontSize: 'var(--text-base)', fontWeight: 'var(--weight-semibold)', display: 'flex', alignItems: 'center', gap: 'var(--space-2)', margin: 0 }}>
              <Star size={16} color="var(--color-secondary)" fill="var(--color-secondary)" aria-hidden="true" />
              Pinned Snippets
              <span className="clipboard-count-pill">
                {pinnedItems.length}
              </span>
            </h2>
            <button
              type="button"
              onClick={() => setIsAdding(!isAdding)}
              className="btn-icon"
              style={{
                width: '28px',
                height: '28px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--color-surface-offset)',
                background: isAdding ? 'var(--color-surface-offset)' : 'transparent'
              }}
              title={isAdding ? 'Close' : 'Add snippet manually'}
              aria-label={isAdding ? 'Close snippet form' : 'Add snippet manually'}
            >
              {isAdding ? <X size={15} aria-hidden="true" /> : <Plus size={15} aria-hidden="true" />}
            </button>
          </div>

          {isAdding && (
            <form onSubmit={handleCreateSnippet} style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--space-2)',
              padding: 'var(--space-3)',
              background: 'var(--color-surface-2)',
              border: '1px solid var(--color-surface-offset)',
              borderRadius: 'var(--radius-md)',
              animation: 'slide-down 150ms var(--ease-enter)'
            }}>
              <input
                autoFocus
                type="text"
                placeholder="Label (optional, e.g. Unity API URL)"
                value={newLabel}
                onChange={e => setNewLabel(e.target.value)}
                style={{
                  background: 'var(--color-surface-1)',
                  border: '1px solid var(--color-surface-offset)',
                  color: 'var(--color-text-base)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '6px 8px',
                  fontSize: 'var(--text-xs)'
                }}
              />
              <textarea
                placeholder="Snippet content…"
                required
                rows={4}
                value={newContent}
                onChange={e => setNewContent(e.target.value)}
                onKeyDown={e => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') handleCreateSnippet(e)
                  if (e.key === 'Escape') setIsAdding(false)
                }}
                style={{
                  background: 'var(--color-surface-1)',
                  border: '1px solid var(--color-surface-offset)',
                  color: 'var(--color-text-base)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '6px 8px',
                  fontSize: 'var(--text-xs)',
                  resize: 'vertical',
                  fontFamily: 'var(--font-mono)'
                }}
              />
              <div style={{ display: 'flex', gap: 'var(--space-2)', justifyContent: 'flex-end', alignItems: 'center' }}>
                <span style={{ marginRight: 'auto', fontSize: 'var(--text-xs)', color: 'var(--color-text-faint)' }}>⌘/Ctrl+Enter to save</span>
                <button
                  type="button"
                  onClick={() => setIsAdding(false)}
                  className="btn-secondary"
                  style={{ fontSize: 'var(--text-xs)', padding: '5px 12px', height: '28px' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={!newContent.trim()}
                  style={{ fontSize: 'var(--text-xs)', padding: '5px 12px', height: '28px', opacity: newContent.trim() ? 1 : 0.5, cursor: newContent.trim() ? 'pointer' : 'not-allowed' }}
                >
                  Save Snippet
                </button>
              </div>
            </form>
          )}

          <div className="row-relative">
            <Search size={14} className="input-icon" />
            <input
              type="text"
              placeholder="Search snippets…"
              aria-label="Search snippets"
              value={searchSnippets}
              onChange={e => setSearchSnippets(e.target.value)}
              onKeyDown={e => { if (e.key === 'Escape') setSearchSnippets('') }}
              style={searchInputStyle}
            />
            {searchSnippets && (
              <button
                onClick={() => setSearchSnippets('')}
                className="btn-icon"
                style={{ position: 'absolute', right: '6px', width: '22px', height: '22px', color: 'var(--color-text-faint)' }}
                title="Clear search"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        <div style={{ flex: 1, overflow: 'auto', padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {filteredSnippets.length === 0 ? (
            <div className="clipboard-empty">
              <Star size={24} style={{ color: 'var(--color-text-faint)' }} aria-hidden="true" />
              <div>
                <p style={{ margin: '0 0 2px 0', fontSize: 'var(--text-xs)', fontWeight: 'var(--weight-semibold)', color: 'var(--color-text-base)' }}>
                  {searchSnippets ? 'No matches' : 'No pinned snippets'}
                </p>
                <p style={{ margin: 0, fontSize: 'var(--text-xs)', maxWidth: '220px' }}>
                  {searchSnippets ? 'Try a different search term.' : 'Star a history item, or save a reusable snippet.'}
                </p>
              </div>
              {!searchSnippets && !isAdding && (
                <button type="button" className="btn-secondary" onClick={() => setIsAdding(true)}>
                  <Plus size={13} aria-hidden="true" />
                  Add Snippet
                </button>
              )}
            </div>
          ) : (
            filteredSnippets.map(item => renderCard(item, 'snippet'))
          )}
        </div>

        <div className="clipboard-footer-hint">
          <Info size={12} color="var(--color-secondary)" className="no-shrink" aria-hidden="true" />
          <span>Click any entry&apos;s text to copy it. Press / to search, or double-click a snippet title to rename.</span>
        </div>

        <ConfirmDialog
          isOpen={isClearConfirmOpen}
          title="Clear History"
          message="Clear all unpinned clipboard history? Pinned snippets are kept."
          confirmText="Clear History"
          isDestructive
          onConfirm={performClearHistory}
          onCancel={() => setIsClearConfirmOpen(false)}
        />
      </div>
    </div>
  )
}
