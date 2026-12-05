import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Plus, Search, FileText, Trash2, Edit3, UploadCloud, X, BookOpen, ExternalLink, Pin, Sparkles, FileType2, Copy, Check, ChevronUp, ChevronDown, ArrowDownAZ, Clock, HardDrive } from 'lucide-react'
import { useToast } from './ui/Toast'
import ConfirmDialog from './ui/ConfirmDialog'
import { useAppStore } from '../store/appStore'
import { useAiEnabled } from '../lib/useAiEnabled'
import { errorMessage } from '../../../shared/errors'
import { COPIED_FEEDBACK_MS } from '../lib/timings'
import { getJsonSetting, setJsonSetting } from '../lib/settings'
import * as cheatsheetsApi from '../data/cheatsheets'
import * as appApi from '../data/app'
import { SkeletonLines, SkeletonList } from './ui/Skeleton'

interface CheatsheetFile {
  name: string
  path: string
  size: number
  mtime: number
}

interface ContentSearchResult {
  name: string
  matchCount: number
  snippets: string[]
}

type SortMode = 'recent' | 'name' | 'size'
type ViewMode = 'pdf' | 'text'

const SORT_LABELS: Record<SortMode, { label: string; icon: React.ReactNode }> = {
  recent: { label: 'Recent', icon: <Clock size={11} /> },
  name: { label: 'Name', icon: <ArrowDownAZ size={11} /> },
  size: { label: 'Size', icon: <HardDrive size={11} /> }
}

const LAST_CHEATSHEET_KEY = 'checkpoint_last_cheatsheet'

function getLastCheatsheet(): string | null {
  try { return localStorage.getItem(LAST_CHEATSHEET_KEY) } catch { return null }
}

function setLastCheatsheet(name: string | null): void {
  try {
    if (name) localStorage.setItem(LAST_CHEATSHEET_KEY, name)
    else localStorage.removeItem(LAST_CHEATSHEET_KEY)
  } catch {}
}

export default function CheatsheetsView() {
  const { toast } = useToast()
  const setRightPanelContent = useAppStore(s => s.setRightPanelContent)
  const pendingCheatsheetName = useAppStore(s => s.pendingCheatsheetName)
  const setPendingCheatsheetName = useAppStore(s => s.setPendingCheatsheetName)
  const listRef = useRef<HTMLDivElement>(null)
  const aiEnabled = useAiEnabled()

  const [cheatsheets, setCheatsheets] = useState<CheatsheetFile[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedPdf, setSelectedPdf] = useState<CheatsheetFile | null>(null)
  const [loading, setLoading] = useState(true)
  const [dragOver, setDragOver] = useState(false)

  const [pinned, setPinned] = useState<string[]>([])
  const [sortMode, setSortMode] = useState<SortMode>(() => {
    try { return (localStorage.getItem('checkpoint_cheatsheet_sort') as SortMode) || 'recent' } catch { return 'recent' }
  })

  const [contentResults, setContentResults] = useState<ContentSearchResult[] | null>(null)
  const [searching, setSearching] = useState(false)

  const [viewMode, setViewMode] = useState<ViewMode>('pdf')
  const [textContent, setTextContent] = useState<string>('')
  const [textLoading, setTextLoading] = useState(false)
  const [textQuery, setTextQuery] = useState('')
  const [activeMatch, setActiveMatch] = useState(0)
  const [copied, setCopied] = useState(false)
  const textContainerRef = useRef<HTMLDivElement>(null)

  const [renamePdf, setRenamePdf] = useState<CheatsheetFile | null>(null)
  const [renameName, setRenameName] = useState('')
  const [deletePdf, setDeletePdf] = useState<CheatsheetFile | null>(null)

  const dragCounter = useRef(0)

  const loadCheatsheets = useCallback(async () => {
    setLoading(true)
    try {
      const list = await cheatsheetsApi.list()
      setCheatsheets(list)
      setSelectedPdf(prev => {
        if (prev && list.some(c => c.name === prev.name)) return prev
        const pending = useAppStore.getState().pendingCheatsheetName
        if (pending) {
          const match = list.find(c => c.name === pending)
          if (match) return match
        }
        const last = getLastCheatsheet()
        if (last) {
          const match = list.find(c => c.name === last)
          if (match) return match
        }
        return null
      })
    } catch (err) {
      console.error('Failed to load cheatsheets:', err)
      toast('Failed to load cheatsheets list', { type: 'error' })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    if (!pendingCheatsheetName || cheatsheets.length === 0) return
    const match = cheatsheets.find(c => c.name === pendingCheatsheetName)
    if (match) {
      setSelectedPdf(match)
      setPendingCheatsheetName(null)
    }
  }, [pendingCheatsheetName, cheatsheets, setPendingCheatsheetName])

  useEffect(() => {
    if (selectedPdf?.name) {
      setLastCheatsheet(selectedPdf.name)
    }
  }, [selectedPdf])

  useEffect(() => {
    loadCheatsheets()
    getJsonSetting<string[]>('cheatsheet_pins', []).then(list => {
      if (Array.isArray(list)) setPinned(list.filter(p => typeof p === 'string'))
    }).catch(() => {})
  }, [loadCheatsheets])

  const handleTogglePin = (name: string, e?: React.MouseEvent) => {
    e?.stopPropagation()
    setPinned(prev => {
      const next = prev.includes(name) ? prev.filter(p => p !== name) : [...prev, name]
      setJsonSetting('cheatsheet_pins', next).catch(() => {})
      return next
    })
  }

  const handleSetSort = (mode: SortMode) => {
    setSortMode(mode)
    try { localStorage.setItem('checkpoint_cheatsheet_sort', mode) } catch {}
  }

  useEffect(() => {
    const q = searchQuery.trim()
    if (q.length < 3) {
      setContentResults(null)
      setSearching(false)
      return
    }
    setSearching(true)
    const timer = setTimeout(async () => {
      try {
        const res = await cheatsheetsApi.search(q)
        setContentResults(res)
      } catch (err) {
        console.warn('Cheatsheet content search failed:', err)
        setContentResults(null)
      } finally {
        setSearching(false)
      }
    }, 350)
    return () => clearTimeout(timer)
  }, [searchQuery])

  useEffect(() => {
    if (viewMode !== 'text' || !selectedPdf) return
    let cancelled = false
    setTextLoading(true)
    cheatsheetsApi.getText(selectedPdf.name)
      .then(t => { if (!cancelled) setTextContent(t || '') })
      .catch(() => { if (!cancelled) setTextContent('') })
      .finally(() => { if (!cancelled) setTextLoading(false) })
    return () => { cancelled = true }
  }, [viewMode, selectedPdf])

  useEffect(() => {
    setTextQuery('')
    setActiveMatch(0)
    setCopied(false)
  }, [selectedPdf])

  const { highlightedParts, matchCount } = useMemo(() => {
    if (!textContent) return { highlightedParts: null as React.ReactNode[] | null, matchCount: 0 }
    const q = textQuery.trim()
    if (q.length < 2) return { highlightedParts: [textContent], matchCount: 0 }

    const parts: React.ReactNode[] = []
    const lower = textContent.toLowerCase()
    const ql = q.toLowerCase()
    let pos = 0
    let idx: number
    let m = 0
    while ((idx = lower.indexOf(ql, pos)) !== -1 && m < 800) {
      parts.push(textContent.slice(pos, idx))
      parts.push(
        <mark
          key={m}
          data-match={m}
          className="cheatsheet-mark"
        >
          {textContent.slice(idx, idx + q.length)}
        </mark>
      )
      pos = idx + q.length
      m++
    }
    parts.push(textContent.slice(pos))
    return { highlightedParts: parts, matchCount: m }
  }, [textContent, textQuery])

  useEffect(() => {
    const container = textContainerRef.current
    if (!container || matchCount === 0) return
    const marks = container.querySelectorAll('mark[data-match]')
    marks.forEach((el, i) => {
      ;(el as HTMLElement).style.outline = i === activeMatch ? '2px solid var(--color-secondary)' : 'none'
    })
    const target = marks[activeMatch] as HTMLElement | undefined
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [activeMatch, matchCount, highlightedParts])

  const gotoMatch = (dir: 1 | -1) => {
    if (matchCount === 0) return
    setActiveMatch(prev => (prev + dir + matchCount) % matchCount)
  }

  const handleCopyText = async () => {
    if (!textContent) return
    try {
      await navigator.clipboard.writeText(textContent)
      setCopied(true)
      setTimeout(() => setCopied(false), COPIED_FEEDBACK_MS)
    } catch { /* clipboard unavailable */ }
  }

  const handleAskAi = (sheetName: string) => {
    setRightPanelContent('ai-chat')
    // let the panel mount before the attach event
    setTimeout(() => {
      window.dispatchEvent(new CustomEvent('checkpoint-ai-attach-cheatsheet', { detail: { name: sheetName } }))
    }, 150)
    toast(`Attached "${sheetName.replace(/\.pdf$/i, '')}": ask away!`, { type: 'success' })
  }

  // opens in text mode with the query filled, so matches are highlighted
  const handleOpenContentHit = (name: string) => {
    const sheet = cheatsheets.find(c => c.name === name)
    if (!sheet) return
    setSelectedPdf(sheet)
    setViewMode('text')
    setTimeout(() => {
      setTextQuery(searchQuery.trim())
      setActiveMatch(0)
    }, 0)
  }

  const handleAddFile = async () => {
    try {
      const srcPath = await cheatsheetsApi.selectFile()
      if (!srcPath) return // cancelled

      setLoading(true)
      const newName = await cheatsheetsApi.add(srcPath)
      toast(`Successfully added cheatsheet: ${newName}`, { type: 'success' })
      await loadCheatsheets()
    } catch (err) {
      console.error('Failed to add cheatsheet:', err)
      toast(errorMessage(err, 'Failed to add cheatsheet file'), { type: 'error' })
    } finally {
      setLoading(false)
    }
  }

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault()
    dragCounter.current++
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setDragOver(true)
    }
  }

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault()
    dragCounter.current--
    if (dragCounter.current === 0) {
      setDragOver(false)
    }
  }

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
  }

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    dragCounter.current = 0

    const files = Array.from(e.dataTransfer.files)
    const pdfs = files.filter(f => f.name.toLowerCase().endsWith('.pdf'))

    if (pdfs.length === 0) {
      toast('Only PDF files are supported.', { type: 'info' })
      return
    }

    setLoading(true)
    let addedCount = 0
    let lastError = ''

    for (const pdf of pdfs) {
      try {
        // electron 32 dropped File.path, resolve via preload
        const filePath = appApi.getPathForFile(pdf)
        if (filePath) {
          await cheatsheetsApi.add(filePath)
          addedCount++
        }
      } catch (err) {
        lastError = errorMessage(err, 'Error uploading')
      }
    }

    if (addedCount > 0) {
      toast(`Successfully uploaded ${addedCount} cheatsheet(s)`, { type: 'success' })
    } else if (lastError) {
      toast(lastError, { type: 'error' })
    }

    await loadCheatsheets()
  }

  const handleRenameClick = (pdf: CheatsheetFile, e: React.MouseEvent) => {
    e.stopPropagation()
    setRenamePdf(pdf)
    const baseName = pdf.name.replace(/\.pdf$/i, '')
    setRenameName(baseName)
  }

  const handleRenameSubmit = async () => {
    if (!renamePdf) return
    const cleanName = renameName.trim()
    if (!cleanName) {
      toast('Filename cannot be empty.', { type: 'info' })
      return
    }

    try {
      await cheatsheetsApi.rename(renamePdf.name, cleanName)
      toast('Cheatsheet renamed successfully', { type: 'success' })

      const newFileName = cleanName.toLowerCase().endsWith('.pdf') ? cleanName : `${cleanName}.pdf`

      // keep the pin on the renamed file
      if (pinned.includes(renamePdf.name)) {
        setPinned(prev => {
          const next = prev.map(p => p === renamePdf.name ? newFileName : p)
          setJsonSetting('cheatsheet_pins', next).catch(() => {})
          return next
        })
      }

      if (selectedPdf && selectedPdf.name === renamePdf.name) {
        setSelectedPdf(prev => prev ? { ...prev, name: newFileName } : null)
        setLastCheatsheet(newFileName)
      }

      setRenamePdf(null)
      await loadCheatsheets()
    } catch (err) {
      console.error('Failed to rename cheatsheet:', err)
      toast(errorMessage(err, 'Failed to rename cheatsheet'), { type: 'error' })
    }
  }

  const handleDeleteClick = (pdf: CheatsheetFile, e: React.MouseEvent) => {
    e.stopPropagation()
    setDeletePdf(pdf)
  }

  const handleDeleteConfirm = async () => {
    if (!deletePdf) return
    try {
      await cheatsheetsApi.remove(deletePdf.name)
      toast('Cheatsheet deleted successfully', { type: 'success' })

      if (pinned.includes(deletePdf.name)) {
        setPinned(prev => {
          const next = prev.filter(p => p !== deletePdf.name)
          setJsonSetting('cheatsheet_pins', next).catch(() => {})
          return next
        })
      }
      if (selectedPdf && selectedPdf.name === deletePdf.name) {
        setSelectedPdf(null)
        setLastCheatsheet(null)
      }

      setDeletePdf(null)
      await loadCheatsheets()
    } catch (err) {
      console.error('Failed to delete cheatsheet:', err)
      toast(errorMessage(err, 'Failed to delete cheatsheet'), { type: 'error' })
    }
  }

  const handleOpenExternal = async () => {
    if (!selectedPdf) return
    const url = `cheatsheet://show/${encodeURIComponent(selectedPdf.name)}`
    if (selectedPdf.path) {
      try {
        const success = await appApi.openPath(selectedPdf.path)
        if (!success) {
          toast('Could not open file in native viewer', { type: 'error' })
        }
      } catch (err) {
        console.error('Failed to open native viewer:', err)
        toast('Could not open file in native viewer', { type: 'error' })
      }
    } else {
      appApi.openExternal(url)
    }
  }

  const { pinnedList, unpinnedList } = useMemo(() => {
    const q = searchQuery.toLowerCase()
    const filtered = cheatsheets.filter(c => c.name.toLowerCase().includes(q))
    const sorter = (a: CheatsheetFile, b: CheatsheetFile) =>
      sortMode === 'name' ? a.name.localeCompare(b.name)
      : sortMode === 'size' ? b.size - a.size
      : b.mtime - a.mtime
    return {
      pinnedList: filtered.filter(c => pinned.includes(c.name)).sort(sorter),
      unpinnedList: filtered.filter(c => !pinned.includes(c.name)).sort(sorter)
    }
  }, [cheatsheets, searchQuery, pinned, sortMode])

  // only sheets not already matched by name
  const contentOnlyHits = useMemo(() => {
    if (!contentResults) return []
    const q = searchQuery.toLowerCase()
    return contentResults.filter(r => !r.name.toLowerCase().includes(q))
  }, [contentResults, searchQuery])


  const contentHitFiles = useMemo(() => {
    return contentOnlyHits
      .map(hit => cheatsheets.find(c => c.name === hit.name))
      .filter((c): c is CheatsheetFile => c != null)
  }, [contentOnlyHits, cheatsheets])

  const allVisibleItems = useMemo(
    () => [...pinnedList, ...unpinnedList, ...contentHitFiles],
    [pinnedList, unpinnedList, contentHitFiles]
  )

  const handleNavigateList = useCallback((direction: 1 | -1) => {
    if (allVisibleItems.length === 0) return
    const curIdx = selectedPdf ? allVisibleItems.findIndex(c => c.name === selectedPdf.name) : -1
    let nextIdx: number
    if (curIdx === -1) {
      nextIdx = direction === 1 ? 0 : allVisibleItems.length - 1
    } else {
      nextIdx = Math.max(0, Math.min(allVisibleItems.length - 1, curIdx + direction))
    }
    const target = allVisibleItems[nextIdx]
    if (target) {
      setSelectedPdf(target)
    }
  }, [allVisibleItems, selectedPdf])

  useEffect(() => {
    if (!selectedPdf) return
    requestAnimationFrame(() => {
      const activeEl = listRef.current?.querySelector('.cheatsheet-item.active') as HTMLElement | null
      if (typeof activeEl?.scrollIntoView === 'function') {
        activeEl.scrollIntoView({ block: 'nearest' })
      }
    })
  }, [selectedPdf])


  const formatSize = (bytes: number) => {
    if (bytes === 0) return '0 B'
    const k = 1024
    const sizes = ['B', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i]
  }

  const renderSheetItem = (pdf: CheatsheetFile) => {
    const isActive = selectedPdf?.name === pdf.name
    const isPinned = pinned.includes(pdf.name)
    const contentHit = contentResults?.find(r => r.name === pdf.name)
    return (
      <div
        key={pdf.name}
        className={`cheatsheet-item ${isActive ? 'active' : ''}`}
        onClick={() => setSelectedPdf(pdf)}
      >
        <FileText size={18} style={{ color: isActive ? 'var(--color-secondary)' : 'var(--color-text-muted)', flexShrink: 0 }} />

        <div className="col-fill">
          <span
            style={{
              fontSize: 'var(--text-xs)',
              fontWeight: isActive ? 'var(--weight-semibold)' : 'var(--weight-normal)',
              color: 'var(--color-text-base)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap'
            }}
            title={pdf.name}
          >
            {isPinned && <Pin size={9} style={{ color: 'var(--color-secondary)', marginRight: '4px', display: 'inline' }} />}
            {pdf.name.replace(/\.pdf$/i, '')}
          </span>
          <span style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)' }}>
            {formatSize(pdf.size)} · {new Date(pdf.mtime).toLocaleDateString()}
            {contentHit && (
              <span style={{ color: 'var(--color-secondary)', fontWeight: 'var(--weight-bold)' }}>
                {' '}· {contentHit.matchCount} match{contentHit.matchCount > 1 ? 'es' : ''}
              </span>
            )}
          </span>
        </div>

        <div className="cheatsheet-item-actions">
          <button
            type="button"
            className="cheatsheet-action-btn"
            onClick={(e) => handleTogglePin(pdf.name, e)}
            title={isPinned ? 'Unpin' : 'Pin to top'}
            aria-label={isPinned ? `Unpin ${pdf.name}` : `Pin ${pdf.name}`}
            style={isPinned ? { color: 'var(--color-secondary)' } : undefined}
          >
            <Pin size={12} aria-hidden="true" />
          </button>
          {aiEnabled && (
            <button
              type="button"
              className="cheatsheet-action-btn"
              onClick={(e) => { e.stopPropagation(); handleAskAi(pdf.name) }}
              title="Ask the AI Assistant about this cheatsheet"
              aria-label={`Ask AI about ${pdf.name}`}
            >
              <Sparkles size={12} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="cheatsheet-action-btn"
            onClick={(e) => handleRenameClick(pdf, e)}
            title="Rename cheatsheet"
            aria-label={`Rename ${pdf.name}`}
          >
            <Edit3 size={12} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="cheatsheet-action-btn cheatsheet-action-btn--danger"
            onClick={(e) => handleDeleteClick(pdf, e)}
            title="Delete cheatsheet"
            aria-label={`Delete ${pdf.name}`}
          >
            <Trash2 size={12} aria-hidden="true" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className="cheatsheets-root"
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {dragOver && (
        <div className="cheatsheet-drag-overlay">
          <UploadCloud size={48} className="animate-bounce" aria-hidden="true" />
          <h3 style={{ fontSize: 'var(--text-lg)', fontWeight: 'var(--weight-bold)', margin: 0 }}>
            Drop PDF here to upload
          </h3>
          <p className="text-hint" style={{ margin: 0 }}>
            Files will be copied to your local cheatsheets catalog
          </p>
        </div>
      )}

      <div className="cheatsheets-sidebar">
        <div className="cheatsheet-search-bar">
          <div className="row">
            <div className="cheatsheet-search-wrap">
              <Search size={14} className="cheatsheet-search-icon" aria-hidden="true" />
              <input
                type="text"
                placeholder="Search names & contents…"
                aria-label="Search cheatsheets"
                className="cheatsheet-search-input"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Escape') {
                    setSearchQuery('')
                  } else if (e.key === 'ArrowDown') {
                    e.preventDefault()
                    handleNavigateList(1)
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault()
                    handleNavigateList(-1)
                  } else if (e.key === 'Enter') {
                    if (allVisibleItems.length > 0 && !selectedPdf) {
                      setSelectedPdf(allVisibleItems[0])
                    }
                  }
                }}
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  title="Clear search"
                  aria-label="Clear search"
                  className="cheatsheet-search-clear"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={handleAddFile}
              className="cheatsheet-upload-btn"
              title="Upload PDF Cheatsheet"
              aria-label="Upload PDF Cheatsheet"
            >
              <Plus size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="row-between">
            <span className="text-micro-faint" style={{ fontVariantNumeric: 'tabular-nums' }}>
              {cheatsheets.length} sheet{cheatsheets.length !== 1 ? 's' : ''}
              {searching && ' · searching…'}
            </span>
            <div className="flex-2px" role="group" aria-label="Sort cheatsheets">
              {(Object.keys(SORT_LABELS) as SortMode[]).map(mode => (
                <button
                  key={mode}
                  type="button"
                  className={`cheatsheet-sort-btn ${sortMode === mode ? 'active' : ''}`}
                  aria-pressed={sortMode === mode}
                  onClick={() => handleSetSort(mode)}
                  title={`Sort by ${SORT_LABELS[mode].label.toLowerCase()}`}
                >
                  {SORT_LABELS[mode].icon}
                  {SORT_LABELS[mode].label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div
          ref={listRef}
          className="cheatsheet-list"
          tabIndex={0}
          role="listbox"
          aria-label="Cheatsheets list"
          onKeyDown={e => {
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
            if (e.key === 'ArrowDown' || e.key === 'j') {
              e.preventDefault()
              handleNavigateList(1)
            } else if (e.key === 'ArrowUp' || e.key === 'k') {
              e.preventDefault()
              handleNavigateList(-1)
            } else if (e.key === 'Enter') {
              if (allVisibleItems.length > 0 && !selectedPdf) {
                setSelectedPdf(allVisibleItems[0])
              }
            }
          }}
        >
          {loading && cheatsheets.length === 0 ? (
            <SkeletonList label="Loading the cheatsheets" count={5} style={{ padding: 'var(--space-3)' }} />
          ) : pinnedList.length === 0 && unpinnedList.length === 0 && contentOnlyHits.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, padding: 'var(--space-4)', textAlign: 'center', gap: 'var(--space-2)' }}>
              <BookOpen size={30} className="text-faint" aria-hidden="true" />
              <p className="text-hint" style={{ margin: 0 }}>
                {searchQuery ? 'No cheatsheets match your query.' : 'No cheatsheets added yet.'}
              </p>
              {!searchQuery && (
                <button type="button" onClick={handleAddFile} className="cheatsheet-toolbar-btn" style={{ marginTop: 'var(--space-1)' }}>
                  <UploadCloud size={13} aria-hidden="true" />
                  Browse PDF
                </button>
              )}
            </div>
          ) : (
            <>
              {pinnedList.length > 0 && (
                <>
                  <div className="cheatsheet-section-label">
                    <Pin size={10} style={{ color: 'var(--color-secondary)' }} aria-hidden="true" />
                    Pinned
                  </div>
                  {pinnedList.map(renderSheetItem)}
                </>
              )}
              {unpinnedList.length > 0 && (
                <>
                  {pinnedList.length > 0 && <div className="cheatsheet-section-label mt-2">All sheets</div>}
                  {unpinnedList.map(renderSheetItem)}
                </>
              )}

              {/* content hits in sheets whose name didn't match */}
              {contentOnlyHits.length > 0 && (
                <>
                  <div className="cheatsheet-section-label" style={{ marginTop: 'var(--space-2)', color: 'var(--color-secondary)' }}>
                    Found inside
                  </div>
                  {contentOnlyHits.map(hit => (
                    <button
                      key={`hit-${hit.name}`}
                      type="button"
                      className="cheatsheet-content-hit"
                      onClick={() => handleOpenContentHit(hit.name)}
                      title="Open in text view with matches highlighted"
                    >
                      <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-base)', fontWeight: 'var(--weight-medium)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <FileType2 size={12} className="icon-accent" aria-hidden="true" />
                        <span className="truncate">{hit.name.replace(/\.pdf$/i, '')}</span>
                        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-secondary)', fontWeight: 'var(--weight-bold)', flexShrink: 0 }}>
                          {hit.matchCount} match{hit.matchCount > 1 ? 'es' : ''}
                        </span>
                      </span>
                      {hit.snippets[0] && (
                        <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-faint)', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          {hit.snippets[0]}
                        </span>
                      )}
                    </button>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      </div>

      <div className="cheatsheets-main">
        {selectedPdf ? (
          <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%' }}>
            <div className="cheatsheet-toolbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minWidth: 0 }}>
                <h2 style={{ fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-semibold)', color: 'var(--color-text-base)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '320px', margin: 0 }}>
                  {selectedPdf.name.replace(/\.pdf$/i, '')}
                </h2>
                <span className="clipboard-count-pill">
                  {formatSize(selectedPdf.size)}
                </span>
              </div>

              <div className="row-wrap">
                <div className="analytics-segmented" role="group" aria-label="Viewer mode">
                  <button
                    type="button"
                    className={`cheatsheet-toolbar-btn ${viewMode === 'pdf' ? 'mode-active' : ''}`}
                    style={{ border: 'none', background: viewMode === 'pdf' ? undefined : 'transparent' }}
                    aria-pressed={viewMode === 'pdf'}
                    onClick={() => setViewMode('pdf')}
                  >
                    <FileText size={12} aria-hidden="true" /> PDF
                  </button>
                  <button
                    type="button"
                    className={`cheatsheet-toolbar-btn ${viewMode === 'text' ? 'mode-active' : ''}`}
                    style={{ border: 'none', background: viewMode === 'text' ? undefined : 'transparent' }}
                    aria-pressed={viewMode === 'text'}
                    onClick={() => setViewMode('text')}
                    title="Extracted text. Searchable and copyable"
                  >
                    <FileType2 size={12} aria-hidden="true" /> Text
                  </button>
                </div>

                {aiEnabled && (
                  <button type="button" className="cheatsheet-toolbar-btn primary" onClick={() => handleAskAi(selectedPdf.name)} title="Attach to the AI Assistant and ask questions about it">
                    <Sparkles size={12} aria-hidden="true" />
                    Ask AI
                  </button>
                )}

                <button type="button" className="cheatsheet-toolbar-btn" onClick={handleOpenExternal}>
                  <ExternalLink size={12} aria-hidden="true" />
                  Open Native
                </button>
              </div>
            </div>

            {viewMode === 'text' && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 'var(--space-2)',
                  padding: '6px var(--space-4)',
                  borderBottom: '1px solid var(--color-surface-offset)',
                  background: 'var(--color-surface-2)',
                  flexShrink: 0
                }}
              >
                <div className="cheatsheet-search-wrap" style={{ maxWidth: '300px' }}>
                  <Search size={13} className="cheatsheet-search-icon" aria-hidden="true" />
                  <input
                    type="text"
                    className="cheatsheet-search-input"
                    style={{ padding: '5px 8px 5px 30px' }}
                    placeholder="Find in document…"
                    aria-label="Find in document"
                    value={textQuery}
                    onChange={e => { setTextQuery(e.target.value); setActiveMatch(0) }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') gotoMatch(e.shiftKey ? -1 : 1)
                      if (e.key === 'Escape') setTextQuery('')
                    }}
                  />
                </div>
                {textQuery.trim().length >= 2 && (
                  <span style={{ fontSize: 'var(--text-xs)', color: matchCount > 0 ? 'var(--color-secondary)' : 'var(--color-text-faint)', fontWeight: 'var(--weight-bold)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                    {matchCount > 0 ? `${activeMatch + 1} / ${matchCount}` : 'No matches'}
                  </span>
                )}
                <button type="button" className="cheatsheet-action-btn" onClick={() => gotoMatch(-1)} disabled={matchCount === 0} title="Previous match (Shift+Enter)" aria-label="Previous match">
                  <ChevronUp size={14} aria-hidden="true" />
                </button>
                <button type="button" className="cheatsheet-action-btn" onClick={() => gotoMatch(1)} disabled={matchCount === 0} title="Next match (Enter)" aria-label="Next match">
                  <ChevronDown size={14} aria-hidden="true" />
                </button>

                <div style={{ marginLeft: 'auto', display: 'flex', gap: 'var(--space-2)', alignItems: 'center' }}>
                  <span className="text-micro-faint" style={{ fontVariantNumeric: 'tabular-nums' }}>
                    {textContent ? `${textContent.split(/\s+/).filter(Boolean).length.toLocaleString()} words` : ''}
                  </span>
                  <button type="button" className="cheatsheet-toolbar-btn" onClick={handleCopyText} disabled={!textContent}>
                    {copied ? <Check size={12} className="text-success" aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    {copied ? 'Copied!' : 'Copy Text'}
                  </button>
                </div>
              </div>
            )}

            {viewMode === 'pdf' ? (
              <iframe
                title={selectedPdf.name}
                src={`cheatsheet://show/${encodeURIComponent(selectedPdf.name)}`}
                className="cheatsheet-pdf-frame"
              />
            ) : (
              <div
                ref={textContainerRef}
                style={{
                  flex: 1,
                  overflowY: 'auto',
                  padding: 'var(--space-5) var(--space-6)',
                  background: 'var(--color-background)'
                }}
              >
                {textLoading ? (
                  <SkeletonLines label="Reading the text out of the PDF" lines={8} />
                ) : !textContent ? (
                  <div className="text-empty">
                    No extractable text found in this PDF (it may be a scanned image).
                  </div>
                ) : (
                  <pre className="cheatsheet-text-pre">
                    {highlightedParts}
                  </pre>
                )}
              </div>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, padding: 'var(--space-6)', gap: 'var(--space-3)' }}>
            <div
              style={{
                width: '56px',
                height: '56px',
                borderRadius: 'var(--radius-lg)',
                background: 'var(--color-surface-1)',
                border: '1px solid var(--color-surface-offset)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--color-text-muted)'
              }}
            >
              <FileText size={26} aria-hidden="true" />
            </div>
            <h3 className="text-item-strong" style={{ margin: 0 }}>
              No Cheatsheet Selected
            </h3>
            <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', textAlign: 'center', maxWidth: '340px', lineHeight: 1.6, margin: 0 }}>
              Select a cheatsheet from the sidebar, or drag &amp; drop a PDF anywhere here to upload it.
              Search also looks <strong>inside</strong> every sheet, and Ask AI lets the assistant answer from one.
            </p>
            <button type="button" onClick={handleAddFile} className="cheatsheet-upload-btn" style={{ marginTop: 'var(--space-1)' }}>
              <UploadCloud size={14} aria-hidden="true" />
              Upload PDF
            </button>
          </div>
        )}
      </div>

      {renamePdf && (
        <div className="cheatsheet-modal-overlay" onClick={() => setRenamePdf(null)}>
          <div className="cheatsheet-modal-box" role="dialog" aria-label="Rename Cheatsheet" onClick={e => e.stopPropagation()}>
            <div className="row-between">
              <h3 className="text-item-bold" style={{ margin: 0 }}>
                Rename Cheatsheet
              </h3>
              <button type="button" className="cheatsheet-action-btn" onClick={() => setRenamePdf(null)} aria-label="Close rename dialog">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="col">
              <label style={{ fontSize: 'var(--text-2xs)', color: 'var(--color-text-muted)', textTransform: 'uppercase', fontWeight: 'var(--weight-bold)' }}>
                New Name
              </label>
              <input
                type="text"
                className="cheatsheet-search-input"
                style={{ paddingLeft: '10px' }}
                value={renameName}
                onChange={e => setRenameName(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') handleRenameSubmit()
                  if (e.key === 'Escape') setRenamePdf(null)
                }}
                autoFocus
              />
            </div>
            <div style={{ display: 'flex', gap: 'var(--space-2)', justifyContent: 'flex-end', marginTop: 'var(--space-1)' }}>
              <button type="button" onClick={() => setRenamePdf(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="button" onClick={handleRenameSubmit} className="cheatsheet-upload-btn">
                Save Name
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!deletePdf}
        title="Delete Cheatsheet"
        message={`Are you sure you want to delete "${deletePdf?.name}"? This file will be permanently removed from disk.`}
        confirmText="Delete File"
        isDestructive
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeletePdf(null)}
      />
    </div>
  )
}
