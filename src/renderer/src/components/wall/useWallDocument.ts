import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '../../store/appStore'
import { useToast } from '../ui/Toast'
import { createWallItem, duplicateItems, normalizeWallDoc, normalizeWallIndex, patchItems, toWallPoint, WALL_COLORS, createWall, duplicateWall as modelDuplicateWall, reorderWall, removeWall, setActiveWall, cycleWall, cameraCentredOn, fitCamera, withFrameContents, DEFAULT_SIZES, wallDocKey, pruneArrows, STROKE_WIDTHS, SMOOTHING_STRENGTH, ARROW_SHAPES, ARROW_LINES, ARROW_HEAD_MODES, extractWallExportMeta, type ArrowShape, type ArrowLine, type ArrowHeads, type WallBinEntry, type WallCamera, type WallDoc, type ImageCrop, type WallIndex, type WallItem, type WallItemKind, type WallRef } from '../../../../shared/wallModel'
import type { WallDrag } from '../../../../shared/wallPointer'
import { initHistory, pushHistory, replacePresent, type History } from '../../../../shared/history'
import { deleteWallDoc, flushWallDoc, loadWallDoc, loadWallIndex, saveWallDoc, saveWallIndex } from '../../lib/wallDoc'
import { errorMessage } from '../../../../shared/errors'
import { isHex } from '../../../../shared/color'
import type { Item, NoteMetadata, Tag } from '../../../../shared/types'
import type { RailTab } from './WallBoardRail'
import { appendPosition, planHandoff } from '../../../../shared/wallBoard'
import { cardFromText, isWritable } from '../../../../shared/wallShape'
import { loadBoardConfig } from '../../lib/boardConfig'
import { getBoolSetting, getNumberSetting, getEnumSetting, getJsonSetting, getStringSetting, setBoolSetting, setJsonSetting, setStringSetting } from '../../lib/settings'
import { useViewShortcuts } from '../../lib/useViewShortcuts'
import { PAN_BUTTONS_KEY, MENU_BUTTON_KEY, PAN_BUTTON_MODES, MENU_BUTTON_MODES, type PanButtons, type MenuButton } from '../../lib/wallInput'
import { DEFAULT_COLUMNS, type ColumnConfig } from '../../../../shared/boardModel'
import { createItem, deleteItem, updateItem, itemPage } from '../../data/items'
import { RAIL_OPEN_KEY, RAIL_WIDTH_KEY, SMOOTHING_KEY, ARROW_SHAPE_KEY, ARROW_LINE_KEY, ARROW_HEADS_KEY, ERASER_MODE_KEY, PEN_PRESETS_KEY, STICKY_COLOR_KEY, clampRail } from './wallPreferences'
import { DEFAULT_PEN_PRESETS, normalizePenPresets, presetFor, withActivePreset, withPresetChange, type PenPresets } from './wallPenPresets'
import * as notesApi from '../../data/notes'
import * as mediaApi from '../../data/media'
import * as appApi from '../../data/app'
import { useCollab } from '../../context/CollabContext'
import { itemLink, parseWallLink } from '../../../../shared/wallLink'
import { applyStyle, placeClip, styleOf, type WallClip } from '../../../../shared/wallClipboard'
import { rememberStyle, rememberedStyle } from './wallClipboardMemory'
import { cameraShowing, grownItem, type Side } from '../../../../shared/wallGrow'
import { cellStickies, MAX_CELLS } from '../../lib/wallCells'
import { binRemoved, restoreEntry } from '../../../../shared/wallBin'
import { frameAround, frameLabel, framesInOrder, type PresentAction } from '../../../../shared/wallFrames'
import type { SearchKind } from '../../../../shared/wallFind'
import { ERASER_MODES, type EraserMode, type WallTool } from './wallTools'
import { addTag, gatherByTag, removeTag, taggable } from '../../../../shared/wallTags'
import { addTopic, layoutMap, mapRoot, mapsOf, withBranches, type TopicPlace } from '../../../../shared/wallMindMap'
import { listTags, resolveTagIds } from '../../data/tags'
import { cropInPlace, isFullCrop } from '../../../../shared/wallCrop'
import { fitImageBox, rowCentres } from '../../../../shared/wallImage'
import { readImageSize, readImageUrlSize } from '../../lib/imageSize'
import { wallIdOf } from '../../../../shared/wallSearch'

export interface Menu { x: number; y: number; itemId: string | null; at: { x: number; y: number } }

/** what an undo step puts back: the items, and the order frames present in, which belongs to the wall too */
export interface WallStep {
  items: WallItem[]
  frameOrder?: string[]
}

const stepOf = (doc: { items: WallItem[]; frameOrder?: string[] }): WallStep =>
  ({ items: doc.items, ...(doc.frameOrder ? { frameOrder: doc.frameOrder } : {}) })

export function useWallDocument() {
  const activeWorkspace = useAppStore(s => s.activeWorkspace)
  const selectItem = useAppStore(s => s.selectItem)
  const setView = useAppStore(s => s.setView)
  const setPendingNoteTitle = useAppStore(s => s.setPendingNoteTitle)
  const pendingCreate = useAppStore(s => s.pendingCreate)
  const setPendingCreate = useAppStore(s => s.setPendingCreate)
  const pendingWallLink = useAppStore(s => s.pendingWallLink)
  const setPendingWallLink = useAppStore(s => s.setPendingWallLink)
  const { toast } = useToast()
  const collab = useCollab()
  const isReadOnly = collab.active && collab.isReadOnly && collab.workspace === activeWorkspace

  const [doc, setDoc] = useState<WallDoc>(() => normalizeWallDoc(null))
  const [cards, setCards] = useState<Item[]>([])
  const [notes, setNotes] = useState<NoteMetadata[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [editingId, setEditingId] = useState<string | null>(null)
  /** one at a time, same corner */
  const [picker, setPicker] = useState<'card' | 'doc' | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [snapping, setSnapping] = useState(false)
  /** the arrow is one-shot, the pen stays armed; Escape leaves either */
  const [tool, setTool] = useState<WallTool>('select')
  const [penColor, setPenColor] = useState(WALL_COLORS[0])
  const [penWidth, setPenWidth] = useState(STROKE_WIDTHS[1])
  const [eraserMode, setEraserModeState] = useState<EraserMode>('stroke')
  const [penPresets, setPenPresets] = useState<PenPresets>(DEFAULT_PEN_PRESETS)
  /** read when a tool is picked, the effect shouldn't re-run on every preset edit */
  const presetsRef = useRef(penPresets)
  presetsRef.current = penPresets
  /** hand-drawn lines are shaky */
  const [smoothing, setSmoothing] = useState(true)
  /** wall coordinates, null when idle */
  const [drawing, setDrawing] = useState<{ x: number; y: number }[] | null>(null)
  /** first pick, waiting for the second */
  const [arrowFrom, setArrowFrom] = useState<string | null>(null)
  /** overId lets the preview snap and the item light up */
  const [arrowDrag, setArrowDrag] = useState<{ fromId: string; at: { x: number; y: number }; overId: string | null } | null>(null)
  /** so it can light up */
  const [arrowEndHover, setArrowEndHover] = useState<string | null>(null)
  const [arrowShape, setArrowShape] = useState<ArrowShape>(ARROW_SHAPES[0])
  const [arrowLine, setArrowLine] = useState<ArrowLine>(ARROW_LINES[0])
  const [arrowHeads, setArrowHeads] = useState<ArrowHeads>(ARROW_HEAD_MODES[0])
  const [marquee, setMarquee] = useState<{ x: number; y: number; width: number; height: number } | null>(null)
  /** so a slow job doesn't look frozen */
  const [busy, setBusy] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  /** Find narrowed to one kind of item */
  const [searchKind, setSearchKind] = useState<SearchKind>('all')
  /** the board's tags, so a sticky's labels match them by name and wear their colour */
  const [boardTags, setBoardTags] = useState<Tag[]>([])
  /** what the keyboard just did, for a screen reader to read out */
  const [announcement, setAnnouncement] = useState('')
  /** re-renders the buttons for the ref-held history */
  const [historyTick, setHistoryTick] = useState(0)

  /** tagged by workspace, or a switch briefly opens the old wall */
  const [index, setIndex] = useState<{ context: string; value: WallIndex } | null>(null)
  const [wallMenuOpen, setWallMenuOpen] = useState(false)
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<WallRef | null>(null)

  /** board beside the wall for dragging cards on */
  const [railOpen, setRailOpen] = useState(false)
  const [railWidth, setRailWidth] = useState(260)
  const [railTab, setRailTab] = useState<RailTab>('board')
  const [railQuery, setRailQuery] = useState('')
  const [columns, setColumns] = useState<ColumnConfig[]>([])
  /** mirrored in a ref, read every pointer move */
  const [dropColumnId, setDropColumnId] = useState<string | null>(null)
  const [bgOpen, setBgOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  /** space pans without putting the tool down */
  const [spaceHeld, setSpaceHeld] = useState(false)
  const [swatchOpen, setSwatchOpen] = useState(false)
  /** the align and space panel, opened from the bar or the menu */
  const [alignOpen, setAlignOpen] = useState(false)
  /** the image whose crop window is open */
  const [cropping, setCropping] = useState<string | null>(null)
  /** the colour the next sticky takes, the last one picked for a sticky */
  const stickyColorRef = useRef(WALL_COLORS[0])
  const [framesOpen, setFramesOpen] = useState(false)
  const [exportOpen, setExportOpen] = useState(false)
  const [binOpen, setBinOpen] = useState(false)
  /** which frame is up while presenting, in reading order */
  const [presenting, setPresenting] = useState<number | null>(null)
  /** the selection bar's link field */
  const [linkOpen, setLinkOpen] = useState(false)
  /** the item waiting for a click on what it should link to */
  const [linkPickFor, setLinkPickFor] = useState<string | null>(null)
  /** an item on another wall, centred once that wall has loaded */
  const pendingJumpRef = useRef<string | null>(null)
  /** bookmarks whose page main is still reading; a view state, never saved */
  const [previewing, setPreviewing] = useState<Set<string>>(new Set())
  /** the last pointer over the wall, so a paste lands under it */
  const pointerRef = useRef<{ clientX: number; clientY: number } | null>(null)
  /** pasting again without moving steps the copies down-right instead of stacking them */
  const lastPasteRef = useRef<{ key: string; count: number } | null>(null)
  const { bindings: keys, match: matchKey } = useViewShortcuts('wall')
  const [panButtons, setPanButtons] = useState<PanButtons>(PAN_BUTTON_MODES[0])
  const [menuButton, setMenuButton] = useState<MenuButton>(MENU_BUTTON_MODES[0])

  const viewportRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<WallDrag>(null)
  /** newest pointer position; a 1000Hz mouse fires ~16 moves a frame */
  const pendingMoveRef = useRef<{ clientX: number; clientY: number; shiftKey: boolean; ctrlKey: boolean } | null>(null)
  const moveFrameRef = useRef<number | null>(null)
  /** pan camera ahead of state; through state every item re-rendered for a moved view */
  const panCameraRef = useRef<WallCamera | null>(null)
  const zoomCommitRef = useRef<number | null>(null)
  /** ahead of state during a move */
  const liveItemsRef = useRef<WallItem[] | null>(null)
  /** ahead of state */
  const marqueeRectRef = useRef<{ x: number; y: number; width: number; height: number } | null>(null)
  /** caught so far, ahead of state */
  const marqueeSelRef = useRef<Set<string> | null>(null)
  /** so a frame only writes the difference */
  const paintedSelRef = useRef<Set<string> | null>(null)
  useEffect(() => () => {
    if (zoomCommitRef.current !== null) window.clearTimeout(zoomCommitRef.current)
  }, [])
  /** decided at drag start: frames bring contents, items mustn't join mid-sweep */
  const movingRef = useRef<Set<string>>(new Set())
  /** barely moved becomes a menu on release */
  const rightPressRef = useRef<{ clientX: number; clientY: number; itemId: string | null; at: { x: number; y: number }; moved: boolean } | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  /** or the exit flush restores them */
  const discardedRef = useRef<Set<string>>(new Set())
  const railHoverRef = useRef<{ overRail: boolean; columnId: string | null }>({ overRail: false, columnId: null })
  /** a ref, the export callback predates the lookup maps */
  const labelRef = useRef<(item: WallItem) => string | undefined>(() => undefined)
  const docRef = useRef(doc)
  docRef.current = doc
  const selectedRef = useRef(selectedIds)
  selectedRef.current = selectedIds

  /** items and frame order, the camera is a view */
  const historyRef = useRef<History<WallStep>>(initHistory({ items: [] }))

  const cardsById = useMemo(() => new Map(cards.map(c => [c.id, c])), [cards])
  const itemsById = useMemo(() => new Map(doc.items.map(i => [i.id, i])), [doc.items])
  const notesByTitle = useMemo(() => new Map(notes.map(n => [n.title, n])), [notes])
  /** by lowercased name, since a sticky stores the name and the board owns the colour */
  const tagColors = useMemo(() => new Map(boardTags.map(t => [t.name.toLowerCase(), t.color])), [boardTags])
  const tagNames = useMemo(() => boardTags.map(t => t.name), [boardTags])
  const selectedItems = doc.items.filter(i => selectedIds.has(i.id))
  const single = selectedItems.length === 1 ? selectedItems[0] : null
  /** restyling needs every selected item to be a connector */
  const arrowsSelected = selectedItems.length > 0 && selectedItems.every(i => i.kind === 'arrow')

  const wallIndex = index?.context === activeWorkspace ? index.value : null
  const activeWall = wallIndex?.walls.find(w => w.id === wallIndex.activeId) ?? null
  /** null until the index is read */
  const docKey = activeWall ? wallDocKey(activeWorkspace, activeWall.id) : null

  /** workspace-wide, survives wall switches */
  useEffect(() => {
    let cancelled = false

    const readCards = (): Promise<void> =>
      itemPage(activeWorkspace, 'card', 1, 500)
        .catch(() => ({ items: [] as Item[] }))
        .then(res => { if (!cancelled) setCards((res.items ?? []).filter(c => c.status !== 'archived')) })

    void readCards()
    Promise.all([
      // notes aren't per-workspace
      notesApi.listNotes().catch(() => [] as NoteMetadata[]),
      // the board's columns, not statuses in use
      loadBoardConfig(activeWorkspace).catch(() => null)
    ]).then(([noteList, config]) => {
      if (cancelled) return
      setNotes(noteList ?? [])
      // defaults, with no columns every card is an orphan
      setColumns(config?.columns ?? DEFAULT_COLUMNS)
    })

    // rail, board and peer moves all arrive here
    const onMutation = (e: Event): void => {
      const type = (e as CustomEvent<{ type?: string }>).detail?.type ?? ''
      if (type === 'createItem' || type === 'updateItem' || type === 'deleteItem') void readCards()
    }
    window.addEventListener('db-mutation', onMutation)

    return () => {
      cancelled = true
      window.removeEventListener('db-mutation', onMutation)
    }
  }, [activeWorkspace])

  /** the board's own tag list, so stickies offer the same names and colours */
  useEffect(() => {
    let cancelled = false
    const read = (): void => {
      void listTags().then(list => { if (!cancelled) setBoardTags(list) }).catch(() => {})
    }
    read()
    const onMutation = (e: Event): void => {
      const type = (e as CustomEvent<{ type?: string }>).detail?.type ?? ''
      if (type === 'createTag' || type === 'updateTag' || type === 'deleteTag') read()
    }
    window.addEventListener('db-mutation', onMutation)
    return () => {
      cancelled = true
      window.removeEventListener('db-mutation', onMutation)
    }
  }, [])

  /** matching the popover's subtree lets the dismissing click through; a backdrop ate it */
  useEffect(() => {
    if (!wallMenuOpen && !bgOpen && !shortcutsOpen && !framesOpen && !exportOpen && !binOpen) return

    const onDown = (e: PointerEvent): void => {
      const inside = (e.target as HTMLElement).closest('[data-wall-popover]')?.getAttribute('data-wall-popover')
      if (inside !== 'wall') { setWallMenuOpen(false); setRenaming(null) }
      if (inside !== 'bg') setBgOpen(false)
      if (inside !== 'keys') setShortcutsOpen(false)
      if (inside !== 'frames') setFramesOpen(false)
      if (inside !== 'export') setExportOpen(false)
      if (inside !== 'bin') setBinOpen(false)
    }

    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [wallMenuOpen, bgOpen, shortcutsOpen, framesOpen, exportOpen, binOpen])

  /** a preference, not part of any wall */
  useEffect(() => {
    let cancelled = false
    Promise.all([
      getBoolSetting(RAIL_OPEN_KEY, false),
      getNumberSetting(RAIL_WIDTH_KEY, 260),
      getNumberSetting(SMOOTHING_KEY, SMOOTHING_STRENGTH),
      getEnumSetting(ARROW_SHAPE_KEY, ARROW_SHAPES, ARROW_SHAPES[0]),
      getEnumSetting(ARROW_LINE_KEY, ARROW_LINES, ARROW_LINES[0]),
      getEnumSetting(ARROW_HEADS_KEY, ARROW_HEAD_MODES, ARROW_HEAD_MODES[0]),
      getEnumSetting(PAN_BUTTONS_KEY, PAN_BUTTON_MODES, PAN_BUTTON_MODES[0]),
      getEnumSetting(MENU_BUTTON_KEY, MENU_BUTTON_MODES, MENU_BUTTON_MODES[0]),
      getEnumSetting(ERASER_MODE_KEY, ERASER_MODES, ERASER_MODES[0]),
      getJsonSetting<unknown>(PEN_PRESETS_KEY, null),
      getStringSetting(STICKY_COLOR_KEY, '')
    ]).then(([open, width, smooth, shape, line, heads, pan, menuOn, eraser, presets, sticky]) => {
      if (cancelled) return
      if (isHex(sticky)) stickyColorRef.current = sticky
      setEraserModeState(eraser)
      setPenPresets(normalizePenPresets(presets))
      setRailOpen(open)
      setRailWidth(clampRail(width))
      setArrowShape(shape)
      setArrowLine(line)
      setArrowHeads(heads)
      setPanButtons(pan)
      setMenuButton(menuOn)
      // stored as a strength from the dial build, above zero is on
      setSmoothing(smooth > 0)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    setIndex(null)
    setWallMenuOpen(false)
    loadWallIndex(activeWorkspace).then(loaded => {
      if (!cancelled) setIndex({ context: activeWorkspace, value: loaded })
    })

    const onIndexRefresh = (e: Event): void => {
      if (cancelled) return
      const custom = e as CustomEvent
      if (custom.detail?.index) {
        setIndex({ context: activeWorkspace, value: normalizeWallIndex(custom.detail.index) })
      } else {
        void loadWallIndex(activeWorkspace).then(loaded => {
          if (!cancelled) setIndex({ context: activeWorkspace, value: loaded })
        })
      }
    }
    window.addEventListener('wall-index-refresh', onIndexRefresh)
    return () => {
      cancelled = true
      window.removeEventListener('wall-index-refresh', onIndexRefresh)
    }
  }, [activeWorkspace])

  useEffect(() => {
    if (!docKey) return
    let cancelled = false
    setLoading(true)
    setSelectedIds(new Set())
    setEditingId(null)

    loadWallDoc(docKey)
      .then(loaded => {
        if (cancelled) return
        const jump = pendingJumpRef.current
        pendingJumpRef.current = null
        const target = jump ? loaded.items.find(i => i.id === jump) : undefined
        const rect = viewportRef.current?.getBoundingClientRect()
        if (target && rect) {
          // same zoom as you left it, a link shouldn't change how close you are
          setDoc({ ...loaded, camera: cameraCentredOn(target, { width: rect.width, height: rect.height }, loaded.camera.zoom) })
          setSelectedIds(new Set([target.id]))
        } else {
          setDoc(loaded)
          if (jump) toast('The linked item was deleted. Edit the link to point somewhere else.')
        }
        historyRef.current = initHistory(stepOf(loaded))
        setHistoryTick(t => t + 1)
      })
      .catch(err => !cancelled && toast(`Could not open the wall: ${errorMessage(err)}`, { type: 'error' }))
      .finally(() => !cancelled && setLoading(false))

    return () => { cancelled = true }
  }, [docKey, toast])

  useEffect(() => {
    if (!docKey) return
    const discarded = discardedRef.current
    const wallId = activeWall?.id
    // on the way out of this wall, while docRef still holds it
    return () => {
      if (discarded.delete(docKey)) return
      void flushWallDoc(docKey, docRef.current, wallId ? { context: activeWorkspace, wallId } : undefined)
    }
  }, [docKey, activeWall?.id, activeWorkspace])

  /** MCP writes and collaborative peer writes; skipped mid-gesture */
  useEffect(() => {
    if (!docKey) return
    const refresh = (e?: Event): void => {
      if (dragRef.current || editingId) return
      const customEvent = e as CustomEvent | undefined
      if (customEvent?.detail?.doc && activeWall && customEvent.detail.wallId === activeWall.id) {
        const loaded = normalizeWallDoc(customEvent.detail.doc)
        // Remote doc syncs must not hijack the local user's viewport unless they are actively following.
        const localCamera = panCameraRef.current ?? docRef.current.camera
        const merged = { ...loaded, camera: localCamera }
        docRef.current = merged
        setDoc(merged)
        historyRef.current = initHistory(stepOf(merged))
        setHistoryTick(t => t + 1)
        return
      }
      void loadWallDoc(docKey).then(loaded => {
        setDoc(loaded)
        historyRef.current = initHistory(stepOf(loaded))
        setHistoryTick(t => t + 1)
      })
    }
    window.addEventListener('wall-refresh', refresh)
    return () => window.removeEventListener('wall-refresh', refresh)
  }, [docKey, editingId, activeWall])

  const write = useCallback((next: WallDoc) => {
    if (isReadOnly) {
      toast('This workspace is shared read-only', { type: 'warning' })
      return
    }
    // read at once, so a press that has just kept a crop starts its drag from the kept picture
    docRef.current = next
    setDoc(next)
    if (docKey && activeWall) {
      saveWallDoc(docKey, next, { context: activeWorkspace, wallId: activeWall.id })
    }
  }, [docKey, activeWall, activeWorkspace, isReadOnly, toast])

  const commitIndex = useCallback((next: WallIndex) => {
    if (isReadOnly) {
      toast('This workspace is shared read-only', { type: 'warning' })
      return
    }
    setIndex({ context: activeWorkspace, value: next })
    void saveWallIndex(activeWorkspace, next)
  }, [activeWorkspace, isReadOnly, toast])

  const switchWall = useCallback((direction: 'next' | 'prev') => {
    if (!wallIndex || wallIndex.walls.length <= 1) return
    const next = cycleWall(wallIndex, direction)
    if (next.activeId !== wallIndex.activeId) {
      commitIndex(next)
      const active = next.walls.find(w => w.id === next.activeId)
      if (active) {
        toast(`Wall: ${active.name}`, { id: 'wall-switch', duration: 1500 })
        setAnnouncement(`Switched to wall ${active.name}`)
      }
    }
  }, [wallIndex, commitIndex, toast, setAnnouncement])

  const addWall = useCallback(() => {
    // from the loaded index, so a slow load can't start a competing list
    if (!wallIndex) return
    commitIndex(createWall(wallIndex).index)
    setWallMenuOpen(false)
  }, [wallIndex, commitIndex])

  const duplicateWall = useCallback(async (sourceWall: WallRef) => {
    if (!wallIndex) return
    const currentKey = wallDocKey(activeWorkspace, wallIndex.activeId)
    await flushWallDoc(currentKey, docRef.current, { context: activeWorkspace, wallId: wallIndex.activeId })

    const sourceKey = wallDocKey(activeWorkspace, sourceWall.id)
    const sourceDoc = sourceWall.id === wallIndex.activeId ? docRef.current : await loadWallDoc(sourceKey)

    const { index: nextIndex, wall: newWall } = modelDuplicateWall(wallIndex, sourceWall.id)
    const newKey = wallDocKey(activeWorkspace, newWall.id)
    await flushWallDoc(newKey, { ...sourceDoc }, { context: activeWorkspace, wallId: newWall.id })

    commitIndex(nextIndex)
    setWallMenuOpen(false)
    toast(`Duplicated "${sourceWall.name}" as "${newWall.name}"`, { id: 'wall-duplicate', duration: 2000 })
    setAnnouncement(`Duplicated wall ${sourceWall.name}`)
  }, [wallIndex, activeWorkspace, commitIndex, toast, setAnnouncement])

  const moveWall = useCallback((id: string, direction: -1 | 1) => {
    if (!wallIndex) return
    const next = reorderWall(wallIndex, id, direction)
    if (next !== wallIndex) {
      commitIndex(next)
    }
  }, [wallIndex, commitIndex])

  const importWallDocument = useCallback(async (content: string | unknown, fileName?: string): Promise<boolean> => {
    if (!wallIndex) return false

    try {
      const meta = extractWallExportMeta(content)
      const norm = normalizeWallDoc(content)

      if (norm.items.length === 0 && !norm.background && !norm.camera) {
        toast('No valid wall content found in file.', { type: 'error' })
        return false
      }

      // Restore bundled image assets so imported walls keep their pictures.
      const parsedObj = typeof content === 'string' ? JSON.parse(content) : content
      if (parsedObj && typeof parsedObj === 'object' && 'assets' in parsedObj && parsedObj.assets && typeof parsedObj.assets === 'object') {
        for (const [filename, b64] of Object.entries(parsedObj.assets as Record<string, unknown>)) {
          if (typeof b64 !== 'string' || !filename) continue
          try {
            const raw = atob(b64.replace(/^data:[^;]+;base64,/, ''))
            const bytes = new Uint8Array(raw.length)
            for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
            await mediaApi.saveNamedBuffer(bytes.buffer, filename)
          } catch (err) {
            console.warn('Failed to restore imported wall image:', filename, err)
          }
        }
      }

      // Flush current wall before switching
      const currentKey = wallDocKey(activeWorkspace, wallIndex.activeId)
      await flushWallDoc(currentKey, docRef.current, { context: activeWorkspace, wallId: wallIndex.activeId })

      // Determine new wall name: meta.name -> fileName cleaned -> 'Imported Wall'
      const cleanFileName = fileName?.replace(/\.json$/i, '').trim()
      const suggestedName = meta.name || cleanFileName || 'Imported Wall'

      // Create new wall entry in index
      const { index: nextIndex, wall: newWall } = createWall(wallIndex, suggestedName)
      const newKey = wallDocKey(activeWorkspace, newWall.id)

      // Flush imported wall doc
      await flushWallDoc(newKey, norm, { context: activeWorkspace, wallId: newWall.id })

      commitIndex(nextIndex)
      setWallMenuOpen(false)
      toast(`Imported wall "${newWall.name}"`, { id: 'wall-import', duration: 2500 })
      setAnnouncement(`Imported wall ${newWall.name}`)
      return true
    } catch (err) {
      toast(`Import failed: ${errorMessage(err)}`, { type: 'error' })
      return false
    }
  }, [wallIndex, activeWorkspace, commitIndex, toast, setAnnouncement])

  /** a drop onto a column is an instruction, so it really moves the card */
  const handOffToColumn = async (columnId: string): Promise<void> => {
    const refs = docRef.current.items
      .filter(i => selectedRef.current.has(i.id) && i.kind === 'card' && i.ref)
      .map(i => i.ref as string)

    if (refs.length === 0) {
      toast('Only cards can be moved to a column.')
      return
    }

    const plan = planHandoff(refs, columnId, cards)
    if (plan.length === 0) {
      toast('Already in that column.')
      return
    }

    try {
      // one at a time, each fires the mutation event
      for (const move of plan) {
        await updateItem(move.id, { status: move.status, position: move.position })
      }
      const name = columns.find(c => c.id === columnId)?.name ?? columnId
      toast(`Moved ${plan.length} card${plan.length === 1 ? '' : 's'} to ${name}.`)
    } catch (err) {
      toast(`Could not move the card: ${errorMessage(err)}`, { type: 'error' })
    }
  }

  const setBackground = useCallback((background: string) => {
    write({ ...docRef.current, background })
  }, [write])

  const toggleRail = useCallback(() => {
    setRailOpen(open => {
      void setBoolSetting(RAIL_OPEN_KEY, !open)
      return !open
    })
  }, [])

  const confirmDeleteWall = useCallback(async () => {
    if (!pendingDelete || !wallIndex) return
    const next = removeWall(wallIndex, pendingDelete.id)
    setPendingDelete(null)
    if (next === wallIndex) return

    const key = wallDocKey(activeWorkspace, pendingDelete.id)
    discardedRef.current.add(key)
    // before the switch, or the exit flush lands after the delete
    await deleteWallDoc(key)
    commitIndex(next)
  }, [pendingDelete, wallIndex, activeWorkspace, commitIndex])

  /** record: false for drag frames, one undo step per gesture; removed items go to Recently deleted in the same write */
  const setItems = useCallback((
    items: WallItem[],
    { record = true, camera, removed, bin }: { record?: boolean; camera?: WallCamera; removed?: WallItem[]; bin?: WallBinEntry[] } = {}
  ) => {
    const step = stepOf({ items, frameOrder: docRef.current.frameOrder })
    historyRef.current = record
      ? pushHistory(historyRef.current, step)
      : replacePresent(historyRef.current, step)
    if (record) setHistoryTick(t => t + 1)
    // in the same write, a setCamera after this would start from the doc without these items
    if (camera) panCameraRef.current = null
    const nextBin = bin ?? (removed && removed.length > 0 ? binRemoved(docRef.current.bin, removed, items, Date.now()) : undefined)
    write({ ...docRef.current, items, ...(camera ? { camera } : {}), ...(nextBin ? { bin: nextBin } : {}) })
  }, [write])

  const setCamera = useCallback((camera: WallCamera) => {
    // the hand-drawn camera is now behind the commit
    panCameraRef.current = null
    const next = { ...docRef.current, camera }
    docRef.current = next
    setDoc(next)
    if (docKey && activeWall) {
      // Camera pans/zooms are local viewport state; persist locally without broadcasting to peers.
      saveWallDoc(docKey, next)
    }
  }, [docKey, activeWall])

  // stable so WallItemView's memo holds
  const onItemTextChange = useCallback((id: string, text: string) => {
    setItems(patchItems(docRef.current.items, new Set([id]), { text }), { record: false })
  }, [setItems])
  const onItemFinishEditing = useCallback(() => {
    setEditingId(null)
    setItems(docRef.current.items)
  }, [setItems])

  /** a text box follows its words; part of the edit or resize that changed them, not an undo step of its own */
  const onItemAutoSize = useCallback((id: string, height: number) => {
    // the item floor, a one-line box would otherwise go below it
    const next = Math.max(32, Math.ceil(height))
    const items = docRef.current.items
    const target = items.find(i => i.id === id)
    if (!target || target.kind !== 'text' || Math.abs(target.height - next) < 1) return
    setItems(items.map(i => (i.id === id ? { ...i, height: next } : i)), { record: false })
  }, [setItems])

  /** a sticky grows as it is written in rather than hiding the last lines; part of that edit, not a step */
  const growItemRoom = useCallback((id: string, extra: number) => {
    const items = docRef.current.items
    const target = items.find(i => i.id === id)
    if (!target || target.locked || extra < 1) return
    const next = Math.ceil(target.height + extra)
    setItems(items.map(i => (i.id === id ? { ...i, height: next } : i)), { record: false })
  }, [setItems])

  /** the kept part stays where it showed, at the same size; null leaves the picture alone */
  const applyCrop = useCallback((id: string, crop: ImageCrop | null) => {
    // a crop kept on the way to cropping another picture leaves that one open
    setCropping(open => (open === id ? null : open))
    if (!crop) return
    const items = docRef.current.items
    const target = items.find(i => i.id === id)
    if (!target || target.locked) return
    const box = cropInPlace(target, crop)
    setItems(items.map(i => {
      if (i.id !== id) return i
      const next = { ...i, ...box }
      if (isFullCrop(crop)) delete next.crop
      else next.crop = crop
      return next
    }))
  }, [setItems])

  /** quarter turns, the way an upright photo is put right; a locked item stays as it is */
  const turnSelection = useCallback((degrees: number) => {
    const items = docRef.current.items
    const chosen = items.filter(i => selectedRef.current.has(i.id) && !i.locked && i.kind !== 'arrow')
    if (chosen.length === 0) return
    const picked = new Set(chosen.map(i => i.id))
    setItems(items.map(i => {
      if (!picked.has(i.id)) return i
      const turned = (((i.rotation ?? 0) + degrees) % 360 + 360) % 360
      const next = { ...i }
      if (turned === 0) delete next.rotation
      else next.rotation = turned
      return next
    }))
  }, [setItems, selectedRef])

  const applyHistory = useCallback((next: History<WallStep>) => {
    historyRef.current = next
    setHistoryTick(t => t + 1)
    const { items, frameOrder } = next.present
    const doc: WallDoc = { ...docRef.current, items }
    if (frameOrder) doc.frameOrder = frameOrder
    else delete doc.frameOrder
    write(doc)
    // the step may have removed selected items
    setSelectedIds(prev => new Set([...prev].filter(id => items.some(i => i.id === id))))
  }, [write])

  /** a gesture's own before and after, taken with the frame order as it stands */
  const stepWith = useCallback((items: WallItem[]): WallStep => stepOf({ items, frameOrder: docRef.current.frameOrder }), [])

  const centreOfView = useCallback((): { x: number; y: number } => {
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect) return { x: 0, y: 0 }
    return toWallPoint({ x: rect.width / 2, y: rect.height / 2 }, docRef.current.camera)
  }, [])

  /** a new sticky takes the colour last picked for one; a colour that changed with every sticky read as random */
  const rememberStickyColor = useCallback((color: string) => {
    if (!isHex(color) || color === stickyColorRef.current) return
    stickyColorRef.current = color
    void setStringSetting(STICKY_COLOR_KEY, color)
  }, [])

  const addItem = useCallback((kind: WallItemKind, extra: Partial<WallItem> = {}, at?: { x: number; y: number }) => {
    const items = docRef.current.items
    const created = createWallItem(kind, at ?? centreOfView(), items, {
      ...(kind === 'note' ? { color: stickyColorRef.current } : {}),
      ...extra
    })
    setItems([...items, created])
    setSelectedIds(new Set([created.id]))
    if (kind === 'note' || kind === 'text' || kind === 'frame' || kind === 'shape' || kind === 'code') setEditingId(created.id)
  }, [centreOfView, setItems])

  /** joined to the source when given an arrow's style; panned into view first, the editor's focus would scroll the wall */
  const growFrom = useCallback((sourceId: string, side: Side, arrow?: Partial<WallItem>) => {
    const items = docRef.current.items
    const source = items.find(i => i.id === sourceId)
    if (!source) return
    const grown = grownItem(items, source, side)
    const added = arrow
      ? [grown, createWallItem('arrow', { x: grown.x, y: grown.y }, [...items, grown], { ...arrow, from: source.id, to: grown.id })]
      : [grown]

    const rect = viewportRef.current?.getBoundingClientRect()
    const camera = panCameraRef.current ?? docRef.current.camera
    const shown = rect ? cameraShowing(camera, { width: rect.width, height: rect.height }, grown) : camera
    setItems([...items, ...added], { camera: shown === docRef.current.camera ? undefined : shown })
    setSelectedIds(new Set([grown.id]))
    setEditingId(grown.id)
  }, [setItems])

  /** the name onto every picked sticky, or off it; nothing to change isn't an undo step */
  const tagSelection = useCallback((name: string) => {
    const items = docRef.current.items
    const next = addTag(items, selectedRef.current, name)
    if (next !== items) setItems(next)
  }, [setItems])

  const untagSelection = useCallback((name: string) => {
    const items = docRef.current.items
    const next = removeTag(items, selectedRef.current, name)
    if (next !== items) setItems(next)
  }, [setItems])

  /** the picked stickies into a frame a tag, or every tagged sticky when nothing is picked */
  const gatherTags = useCallback(() => {
    const items = docRef.current.items
    const picked = new Set(
      [...selectedRef.current].filter(id => {
        const item = items.find(i => i.id === id)
        return !!item && taggable(item) && (item.tags?.length ?? 0) > 0
      })
    )
    const result = gatherByTag(items, picked)
    if (result.clusters === 0) {
      toast('Tag some stickies first, then gather them.')
      return
    }
    setItems(result.items)
    toast(`Gathered ${result.clusters} tag${result.clusters === 1 ? '' : 's'} into frames.`)
  }, [setItems, toast])

  /** the centre topic of a new map, named straight away */
  const addMindMap = useCallback((at?: { x: number; y: number }) => {
    const items = docRef.current.items
    const root = mapRoot(items, at ?? centreOfView())
    setItems([...items, root])
    setSelectedIds(new Set([root.id]))
    setEditingId(root.id)
  }, [centreOfView, setItems])

  /** Tab or Enter in a topic: the next one under it or beside it, laid out and ready to type in */
  const addMapTopic = useCallback((fromId: string, place: TopicPlace) => {
    const result = addTopic(docRef.current.items, fromId, place)
    if (!result) return
    const rect = viewportRef.current?.getBoundingClientRect()
    const camera = panCameraRef.current ?? docRef.current.camera
    const shown = rect ? cameraShowing(camera, { width: rect.width, height: rect.height }, result.topic) : camera
    setItems(result.items, { camera: shown === docRef.current.camera ? undefined : shown })
    setSelectedIds(new Set([result.topic.id]))
    setEditingId(result.topic.id)
  }, [setItems])

  /** after dragging topics about, the tree again */
  const tidyMap = useCallback((mapId: string) => {
    const items = docRef.current.items
    const next = layoutMap(items, mapId)
    if (next !== items) setItems(next)
  }, [setItems])

  const removeSelected = useCallback(() => {
    const ids = selectedRef.current
    if (ids.size === 0) return
    const items = docRef.current.items
    // a topic takes the branch under it, or its children would hang from nothing
    const wanted = withBranches(items, ids)
    const gone = items.filter(i => wanted.has(i.id))
    // prune arrows too, or a dangling one stays invisible and unselectable
    const kept = pruneArrows(items.filter(i => !wanted.has(i.id)))
    const keptIds = new Set(kept.map(i => i.id))
    // the maps a branch left close the gap
    const tidied = mapsOf(gone).reduce((list, mapId) => layoutMap(list, mapId), kept)
    // the pruned arrows go in the bin too, so they come back with their items
    setItems(tidied, { removed: items.filter(i => !keptIds.has(i.id)) })
    setSelectedIds(new Set())
    toast(`Removed ${gone.length} item${gone.length === 1 ? '' : 's'}.`, {
      action: { label: 'Undo', onClick: () => setItems([...docRef.current.items, ...gone]) }
    })
  }, [setItems, toast])

  const duplicateSelected = useCallback(() => {
    const ids = selectedRef.current
    if (ids.size === 0) return
    const copies = duplicateItems(docRef.current.items, ids)
    setItems([...docRef.current.items, ...copies])
    setSelectedIds(new Set(copies.map(c => c.id)))
  }, [setItems])

  const toggleLock = useCallback(() => {
    const ids = selectedRef.current
    const items = docRef.current.items
    const chosen = items.filter(i => ids.has(i.id))
    if (chosen.length === 0) return
    // a mixed selection locks everything
    const lock = chosen.some(i => !i.locked)
    setItems(items.map(i => (ids.has(i.id) ? { ...i, locked: lock ? true : undefined } : i)))
  }, [setItems])

  /** a row below the source, maps as a strip */
  const placeDerived = useCallback((source: WallItem, made: { filename: string; label: string; width: number; height: number }[]) => {
    const items = [...docRef.current.items]
    const created: WallItem[] = []
    made.forEach((m, i) => {
      created.push(createWallItem('image', {
        x: source.x + i * (source.width + 16) + source.width / 2,
        y: source.y + source.height + 16 + source.height / 2
      }, [...items, ...created], {
        ref: m.filename,
        text: `${source.text ?? 'image'}, ${m.label}`,
        width: source.width,
        height: source.height
      }))
    })
    setItems([...items, ...created])
    setSelectedIds(new Set(created.map(c => c.id)))
  }, [setItems])

  /** waiting toast and one error path */
  const runImageOp = useCallback(async (label: string, job: () => Promise<void>) => {
    setBusy(label)
    try {
      await job()
    } catch (err) {
      toast(`${label} failed: ${errorMessage(err)}`, { type: 'error' })
    } finally {
      setBusy(null)
    }
  }, [toast])

  const openCard = useCallback((item: WallItem) => {
    if (item.kind === 'card' && item.ref) selectItem(item.ref)
  }, [selectItem])

  /** web links leave through main, which checks the scheme again; item links pan at the current zoom */
  const followLink = useCallback((link: string) => {
    const parsed = parseWallLink(link)
    if (!parsed) { toast('That link can\'t be opened. Edit it to fix the address.', { type: 'error' }); return }

    if (parsed.type === 'url') {
      appApi.openExternal(parsed.url).catch(err => toast(`Could not open the link: ${errorMessage(err)}`, { type: 'error' }))
      return
    }

    if (!wallIndex) return
    if (parsed.wallId !== wallIndex.activeId) {
      if (!wallIndex.walls.some(w => w.id === parsed.wallId)) {
        toast('The linked wall was deleted. Edit the link to point somewhere else.')
        return
      }
      // the doc load centres it once that wall is open
      pendingJumpRef.current = parsed.itemId
      commitIndex(setActiveWall(wallIndex, parsed.wallId))
      return
    }

    const target = docRef.current.items.find(i => i.id === parsed.itemId)
    if (!target) { toast('The linked item was deleted. Edit the link to point somewhere else.'); return }
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect) return
    setCamera(cameraCentredOn(target, { width: rect.width, height: rect.height }, docRef.current.camera.zoom))
    setSelectedIds(new Set([target.id]))
  }, [wallIndex, commitIndex, setCamera, toast])

  /** what a double-click or Enter does: open what leads somewhere, write in what holds words */
  const openItem = useCallback((item: WallItem) => {
    if (item.locked) return
    if (item.kind === 'card') { openCard(item); return }
    if (item.kind === 'doc') {
      // Notes opens the title on arrival
      if (item.ref) {
        setPendingNoteTitle(item.ref)
        setView('notes')
      }
      return
    }
    if (item.kind === 'bookmark') {
      if (item.link) followLink(item.link)
      return
    }
    // a picture holds no words, so opening it is the crop window
    if (item.kind === 'image') { setCropping(item.id); return }
    setEditingId(item.id)
  }, [openCard, followLink, setPendingNoteTitle, setView])

  /** picked and panned into view by the least amount, with a word for the screen reader */
  const showItem = useCallback((item: WallItem, spoken?: string) => {
    setSelectedIds(new Set([item.id]))
    const rect = viewportRef.current?.getBoundingClientRect()
    if (rect) {
      const camera = panCameraRef.current ?? docRef.current.camera
      const shown = cameraShowing(camera, { width: rect.width, height: rect.height }, item)
      if (shown !== camera) setCamera(shown)
    }
    if (spoken) setAnnouncement(spoken)
  }, [setCamera])

  /** one undo step; undefined removes it; a locked item keeps its link like its text */
  const setItemLink = useCallback((id: string, link: string | undefined) => {
    setItems(docRef.current.items.map(i => {
      if (i.id !== id || i.locked) return i
      const next = { ...i, link }
      if (!link) delete next.link
      return next
    }))
  }, [setItems])

  const copyItemLink = useCallback((item: WallItem) => {
    if (!activeWall) return
    navigator.clipboard.writeText(itemLink(activeWall.id, item.id))
      .then(() => toast('Link copied. Paste it into another item\'s link, on any wall.'))
      .catch(err => toast(`Could not copy the link: ${errorMessage(err)}`, { type: 'error' }))
  }, [activeWall, toast])

  /** the next click on an item becomes the link target */
  const startLinkPick = useCallback((id: string) => {
    setLinkOpen(false)
    setTool('select')
    setLinkPickFor(id)
  }, [])

  /** main reads the page; the card is already placed, so a slow or failed read only leaves it plain */
  const refreshPreview = useCallback(async (id: string) => {
    const link = parseWallLink(docRef.current.items.find(i => i.id === id)?.link)
    // mailto has no page to read, the address is the card
    if (link?.type !== 'url' || !/^https?:/.test(link.url)) return

    setPreviewing(prev => new Set(prev).add(id))
    try {
      const preview = await mediaApi.linkPreview(link.url)
      const current = docRef.current.items.find(i => i.id === id)
      // gone, or another wall is open by now
      if (!current || current.link !== link.url) return
      if (!preview) {
        toast(`Could not read ${link.host}. The card still opens it, and Refresh preview tries again.`)
        return
      }
      // folded into the paste's undo step, not one of its own
      setItems(docRef.current.items.map(i => i.id === id
        ? {
            ...i,
            text: preview.title ?? i.text,
            summary: preview.description ?? i.summary,
            ref: preview.icon ?? i.ref,
            ...(preview.image ? { previewImage: preview.image, height: Math.max(i.height, 230) } : {})
          }
        : i
      ), { record: false })
    } catch (err) {
      toast(`Could not read ${link.host}: ${errorMessage(err)}`, { type: 'error' })
    } finally {
      setPreviewing(prev => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }, [setItems, toast])

  /** a pasted or dropped address becomes a card that fills in once main has read the page */
  const addBookmark = useCallback((link: string, at?: { x: number; y: number }) => {
    const parsed = parseWallLink(link)
    if (parsed?.type !== 'url') return
    const items = docRef.current.items
    const created = createWallItem('bookmark', at ?? centreOfView(), items, { link: parsed.url, text: parsed.host })
    setItems([...items, created])
    setSelectedIds(new Set([created.id]))
    void refreshPreview(created.id)
  }, [centreOfView, setItems, refreshPreview])

  /** under the pointer while it's over the wall, else the middle of the view */
  const pastePoint = useCallback((): { x: number; y: number } => {
    const rect = viewportRef.current?.getBoundingClientRect()
    const pointer = pointerRef.current
    const overWall = rect && pointer &&
      pointer.clientX >= rect.left && pointer.clientX <= rect.right &&
      pointer.clientY >= rect.top && pointer.clientY <= rect.bottom
    const at = rect && pointer && overWall
      ? toWallPoint({ x: pointer.clientX - rect.left, y: pointer.clientY - rect.top }, docRef.current.camera)
      : centreOfView()

    const key = `${Math.round(at.x)},${Math.round(at.y)}`
    const count = lastPasteRef.current?.key === key ? lastPasteRef.current.count + 1 : 0
    lastPasteRef.current = { key, count }
    return { x: at.x + count * 24, y: at.y + count * 24 }
  }, [centreOfView])

  /** cards belong to their workspace's board; copied into another one they'd only say they're missing */
  const pasteClip = useCallback((clip: WallClip, at?: { x: number; y: number }) => {
    const items = docRef.current.items
    const known = pruneArrows(clip.items.filter(i => i.kind !== 'card' || cardsById.has(i.ref ?? '')))
    const leftBehind = clip.items.filter(i => i.kind === 'card').length - known.filter(i => i.kind === 'card').length
    if (leftBehind > 0) {
      toast(`${leftBehind} card${leftBehind === 1 ? '' : 's'} stayed behind. A card can only go on its own workspace's walls.`)
    }

    const placed = placeClip({ ...clip, items: known }, items, at ?? pastePoint())
    if (placed.length === 0) return
    setItems([...items, ...placed])
    setEditingId(null)
    setSelectedIds(new Set(placed.map(i => i.id)))
  }, [cardsById, pastePoint, setItems, toast])

  const mergeWallItems = useCallback((content: string | unknown, at?: { x: number; y: number }): boolean => {
    try {
      const norm = normalizeWallDoc(content)
      if (norm.items.length === 0) {
        toast('No wall items found in file to import.', { type: 'error' })
        return false
      }

      const items = docRef.current.items
      // Cards belong to workspace board
      const known = pruneArrows(norm.items.filter(i => i.kind !== 'card' || cardsById.has(i.ref ?? '')))
      const leftBehind = norm.items.filter(i => i.kind === 'card').length - known.filter(i => i.kind === 'card').length
      if (leftBehind > 0) {
        toast(`${leftBehind} card${leftBehind === 1 ? '' : 's'} stayed behind. A card can only go on its own workspace's walls.`)
      }

      const placed = placeClip({ version: 1, items: known }, items, at ?? centreOfView())
      if (placed.length === 0) return false

      setItems([...items, ...placed])
      setEditingId(null)
      setSelectedIds(new Set(placed.map(i => i.id)))
      toast(`Imported ${placed.length} item${placed.length === 1 ? '' : 's'}.`, { id: 'wall-merge-import', duration: 2000 })
      return true
    } catch (err) {
      toast(`Import failed: ${errorMessage(err)}`, { type: 'error' })
      return false
    }
  }, [cardsById, centreOfView, setItems, toast])

  /** a spreadsheet range, a sticky a cell in the grid they sat in */
  const pasteCells = useCallback((rows: string[][]) => {
    const filled = rows.flat().filter(cell => cell.trim()).length
    if (filled > MAX_CELLS) {
      toast(`That's ${filled} cells, more than the ${MAX_CELLS} one paste turns into stickies. Copy a smaller range.`)
      return
    }
    const items = docRef.current.items
    const made = cellStickies(rows, pastePoint(), items)
    setItems([...items, ...made])
    setEditingId(null)
    setSelectedIds(new Set(made.map(i => i.id)))
  }, [pastePoint, setItems, toast])

  /** takes a frame's contents too, the same set the copy carried */
  const cutSelected = useCallback(() => {
    const items = docRef.current.items
    const ids = withFrameContents(items, selectedRef.current)
    const gone = items.filter(i => ids.has(i.id))
    if (gone.length === 0) return
    const kept = pruneArrows(items.filter(i => !ids.has(i.id)))
    const keptIds = new Set(kept.map(i => i.id))
    setItems(kept, { removed: items.filter(i => !keptIds.has(i.id)) })
    setSelectedIds(new Set())
    toast(`Cut ${gone.length} item${gone.length === 1 ? '' : 's'}.`, {
      action: { label: 'Undo', onClick: () => setItems([...docRef.current.items, ...gone]) }
    })
  }, [setItems, toast])

  const copyStyle = useCallback(() => {
    const chosen = docRef.current.items.filter(i => selectedRef.current.has(i.id))
    if (chosen.length !== 1) {
      toast('Select one item to copy its style.')
      return
    }
    rememberStyle(styleOf(chosen[0]))
    toast(keys.wall_paste_style
      ? `Style copied. Select items and press ${keys.wall_paste_style} to paste it.`
      : 'Style copied. Select items and use Paste style from the right-click menu.')
  }, [keys.wall_paste_style, toast])

  const pasteStyle = useCallback(() => {
    const style = rememberedStyle()
    if (!style) {
      toast('Nothing to paste yet. Select an item and use Copy style first.')
      return
    }
    if (selectedRef.current.size === 0) return
    setItems(applyStyle(docRef.current.items, selectedRef.current, style))
  }, [setItems, toast])

  /** each becomes a real card at the end of the board's first column, and stays on the wall as that card */
  const makeCards = useCallback(async () => {
    const column = columns[0]
    if (!column) {
      toast('Add a column to the board first, a card needs somewhere to go.')
      return
    }
    const sources = docRef.current.items.filter(i => selectedRef.current.has(i.id) && isWritable(i.kind) && !i.locked)
    if (sources.length === 0) return

    const made: { source: WallItem; card: Item }[] = []
    let position = appendPosition(cards.filter(c => c.status === column.id))
    try {
      for (const source of sources) {
        const { title, body } = cardFromText(source.text ?? '')
        // a sticky's tags become the card's by name, reusing the board's own and making what it hasn't got
        const tagIds = await resolveTagIds((source.tags ?? []).map(name => ({
          name,
          color: tagColors.get(name.toLowerCase()) ?? '#535e85'
        })))
        const card = await createItem({
          type: 'card', context: activeWorkspace, title, body, status: column.id,
          priority: 0, position, due_at: null, metadata: '{}'
        }, tagIds)
        made.push({ source, card })
        // the board's gap, so the cards keep the order they were picked in
        position += 1000
      }
    } catch (err) {
      toast(`Could not make ${made.length === 0 ? 'the card' : 'every card'}: ${errorMessage(err)}`, { type: 'error' })
    }
    if (made.length === 0) return

    setCards(prev => [...prev, ...made.map(m => m.card)])
    const cardFor = new Map(made.map(m => [m.source.id, m.card]))
    const size = DEFAULT_SIZES.card
    setItems(docRef.current.items.map((item): WallItem => {
      const card = cardFor.get(item.id)
      if (!card) return item
      // the same id, so arrows to the sticky point at its card now
      return {
        id: item.id,
        kind: 'card',
        ref: card.id,
        x: item.x + item.width / 2 - size.width / 2,
        y: item.y + item.height / 2 - size.height / 2,
        width: size.width,
        height: size.height,
        z: item.z,
        ...(item.rotation ? { rotation: item.rotation } : {}),
        ...(item.link ? { link: item.link } : {}),
        ...(item.group ? { group: item.group } : {})
      }
    }))

    const sourceById = new Map(made.map(m => [m.source.id, m.source]))
    toast(`Made ${made.length} card${made.length === 1 ? '' : 's'} in ${column.name}.`, {
      action: {
        label: 'Undo',
        onClick: () => {
          // the cards only just exist, nothing on the board can depend on them yet
          Promise.all(made.map(m => deleteItem(m.card.id)))
            .catch(err => toast(`Could not remove the cards: ${errorMessage(err)}`, { type: 'error' }))
          setCards(prev => prev.filter(c => !made.some(m => m.card.id === c.id)))
          setItems(docRef.current.items.map(item => sourceById.get(item.id) ?? item))
        }
      }
    })
  }, [columns, cards, activeWorkspace, setItems, tagColors, toast])

  /** back above everything and selected, so it's plain what came back */
  const restoreDeleted = useCallback((entryId: string) => {
    const result = restoreEntry(docRef.current.bin, docRef.current.items, entryId)
    if (!result) return
    setItems(result.items, { bin: result.bin })
    setSelectedIds(new Set(result.restored.map(i => i.id)))
    toast(`Brought back ${result.restored.length} item${result.restored.length === 1 ? '' : 's'}.`)
  }, [setItems, toast])

  /** named straight away, a frame is mostly its label */
  const frameSelection = useCallback(() => {
    const items = docRef.current.items
    const frame = frameAround(items, withFrameContents(items, selectedRef.current))
    if (!frame) return
    setItems([...items, frame])
    setSelectedIds(new Set([frame.id]))
    setEditingId(frame.id)
  }, [setItems])

  /** the whole frame in view with a little room round it */
  const showFrame = useCallback((frame: WallItem, padding = 48) => {
    const rect = viewportRef.current?.getBoundingClientRect()
    if (!rect) return
    setCamera(fitCamera([frame], { width: rect.width, height: rect.height }, padding))
  }, [setCamera])

  const cycleFrame = useCallback((direction: 1 | -1) => {
    const frames = framesInOrder(docRef.current.items, docRef.current.frameOrder)
    if (frames.length === 0) return
    const currentIdx = frames.findIndex(f => selectedRef.current.has(f.id))
    let nextIdx: number
    if (currentIdx === -1) {
      nextIdx = direction === 1 ? 0 : frames.length - 1
    } else {
      nextIdx = (currentIdx + direction + frames.length) % frames.length
    }
    const target = frames[nextIdx]
    if (target) {
      showFrame(target)
      setSelectedIds(new Set([target.id]))
      toast(`Frame ${nextIdx + 1} of ${frames.length}: ${frameLabel(target, nextIdx)}`, { id: 'frame-cycle', duration: 1500 })
    }
  }, [showFrame, setSelectedIds, toast])

  const startPresenting = useCallback((index = 0) => {
    const count = framesInOrder(docRef.current.items, docRef.current.frameOrder).length
    if (count === 0) {
      toast('Add a frame first. Each frame is a slide.')
      return
    }
    setSelectedIds(new Set())
    setEditingId(null)
    setMenu(null)
    setTool('select')
    setPresenting(Math.min(Math.max(0, index), count - 1))
    // the canvas alone fills the screen; a window that won't go fullscreen presents in place
    viewportRef.current?.requestFullscreen?.().catch(() => {})
  }, [toast])

  const stopPresenting = useCallback(() => {
    setPresenting(null)
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  }, [])

  const stepPresenting = useCallback((action: PresentAction | 1 | -1) => {
    if (action === 'exit') {
      stopPresenting()
      return
    }
    const count = framesInOrder(docRef.current.items, docRef.current.frameOrder).length
    setPresenting(current => {
      if (current === null || count === 0) return current
      const next = action === 'first' ? 0
        : action === 'last' ? count - 1
        : current + (action === 'next' || action === 1 ? 1 : -1)
      return Math.min(Math.max(0, next), count - 1)
    })
  }, [stopPresenting])

  // the frame fills the view each step, and again once fullscreen or a resize changes the view's size
  useEffect(() => {
    if (presenting === null) return
    const fit = (): void => {
      const frame = framesInOrder(docRef.current.items, docRef.current.frameOrder)[presenting]
      if (frame) showFrame(frame, 24)
    }
    const pending = requestAnimationFrame(fit)
    const onFullscreen = (): void => {
      // Esc in fullscreen is the browser's own and never reaches the page's keys
      if (document.fullscreenElement) fit()
      else setPresenting(null)
    }
    window.addEventListener('resize', fit)
    document.addEventListener('fullscreenchange', onFullscreen)
    return () => {
      cancelAnimationFrame(pending)
      window.removeEventListener('resize', fit)
      document.removeEventListener('fullscreenchange', onFullscreen)
    }
  }, [presenting, showFrame])

  /** undefined goes back to reading order; an undo step like moving an item */
  const setFrameOrder = useCallback((order: string[] | undefined) => {
    const next = { ...docRef.current }
    if (order && order.length > 0) next.frameOrder = order
    else delete next.frameOrder
    historyRef.current = pushHistory(historyRef.current, stepOf(next))
    setHistoryTick(t => t + 1)
    write(next)
  }, [write])

  const setEraserMode = useCallback((mode: EraserMode) => {
    setEraserModeState(mode)
    void setStringSetting(ERASER_MODE_KEY, mode)
  }, [])

  const savePresets = useCallback((next: PenPresets) => {
    setPenPresets(next)
    void setJsonSetting(PEN_PRESETS_KEY, next)
  }, [])

  // a pen or highlighter picks up where its preset left off
  useEffect(() => {
    if (tool !== 'pen' && tool !== 'highlighter') return
    const preset = presetFor(presetsRef.current, tool)
    setPenColor(preset.color)
    setPenWidth(preset.width)
  }, [tool])

  /** colour and width edit the picked preset while a pen or highlighter is out */
  const choosePenColor = useCallback((color: string) => {
    setPenColor(color)
    if (tool === 'pen' || tool === 'highlighter') savePresets(withPresetChange(presetsRef.current, tool, { color }))
  }, [tool, savePresets])

  const choosePenWidth = useCallback((width: number) => {
    setPenWidth(width)
    if (tool === 'pen' || tool === 'highlighter') savePresets(withPresetChange(presetsRef.current, tool, { width }))
  }, [tool, savePresets])

  const pickPreset = useCallback((index: number) => {
    if (tool !== 'pen' && tool !== 'highlighter') return
    const next = withActivePreset(presetsRef.current, tool, index)
    savePresets(next)
    const preset = presetFor(next, tool)
    setPenColor(preset.color)
    setPenWidth(preset.width)
  }, [tool, savePresets])

  const placeImageFiles = useCallback(async (files: File[], at?: { x: number; y: number }) => {
    const images = files.filter(f => f.type.startsWith('image/'))
    if (images.length === 0) return
    const saved: { filename: string; name: string; size: { width: number; height: number } }[] = []
    for (const file of images) {
      try {
        const buffer = await file.arrayBuffer()
        const ext = (file.type.split('/')[1] || 'png').replace('+xml', '')
        const filename = await mediaApi.saveFromBuffer(buffer, ext)
        // its own shape, or the old box when it can't be read
        let natural = await readImageSize(file)
        if (!natural) {
          natural = await readImageUrlSize(`checkpoint-media://${filename}`)
        }
        const size = fitImageBox(natural) ?? DEFAULT_SIZES.image
        saved.push({ filename, name: file.name, size })
        window.dispatchEvent(
          new CustomEvent('collab-broadcast-asset', {
            detail: { filename, buffer, mimeType: file.type }
          })
        )
      } catch (err) {
        toast(`Could not add ${file.name || 'an image'}: ${errorMessage(err)}`, { type: 'error' })
      }
    }
    if (saved.length === 0) return

    // side by side, one undo step for the whole drop; one after another they landed in a pile
    const items = docRef.current.items
    const centres = rowCentres(saved.map(s => s.size), at ?? centreOfView())
    const placed = saved.reduce<WallItem[]>((made, picture, i) => [
      ...made,
      createWallItem('image', centres[i], [...items, ...made], {
        ref: picture.filename, text: picture.name, ...picture.size
      })
    ], [])
    setItems([...items, ...placed])
    setSelectedIds(new Set(placed.map(p => p.id)))
  }, [centreOfView, setItems, toast])

  /** what the palette asked for on the way here: a wall or an item to open, or something to make */
  useEffect(() => {
    if (loading || !wallIndex) return
    if (pendingWallLink) {
      setPendingWallLink(null)
      const wallId = wallIdOf(pendingWallLink)
      if (!wallId) followLink(pendingWallLink)
      else if (!wallIndex.walls.some(w => w.id === wallId)) toast('That wall was deleted.')
      else if (wallId !== wallIndex.activeId) commitIndex(setActiveWall(wallIndex, wallId))
    }
    if (pendingCreate === 'sticky') { setPendingCreate(null); addItem('note') }
    if (pendingCreate === 'wall') { setPendingCreate(null); addWall() }
  }, [loading, wallIndex, pendingWallLink, pendingCreate, setPendingWallLink, setPendingCreate, followLink, commitIndex, addItem, addWall, toast])


  return {
    activeWorkspace,
    setView,
    setPendingNoteTitle,
    toast,
    doc,
    cards,
    notes,
    loading,
    selectedIds,
    setSelectedIds,
    editingId,
    setEditingId,
    picker,
    setPicker,
    menu,
    setMenu,
    snapping,
    setSnapping,
    tool,
    setTool,
    penColor,
    setPenColor,
    penWidth,
    setPenWidth,
    smoothing,
    setSmoothing,
    drawing,
    setDrawing,
    arrowFrom,
    setArrowFrom,
    arrowDrag,
    setArrowDrag,
    arrowEndHover,
    setArrowEndHover,
    arrowShape,
    setArrowShape,
    arrowLine,
    setArrowLine,
    arrowHeads,
    setArrowHeads,
    marquee,
    setMarquee,
    busy,
    setBusy,
    query,
    setQuery,
    historyTick,
    setHistoryTick,
    wallMenuOpen,
    setWallMenuOpen,
    renaming,
    setRenaming,
    pendingDelete,
    setPendingDelete,
    railOpen,
    railWidth,
    setRailWidth,
    railTab,
    setRailTab,
    railQuery,
    setRailQuery,
    columns,
    dropColumnId,
    setDropColumnId,
    bgOpen,
    setBgOpen,
    shortcutsOpen,
    setShortcutsOpen,
    spaceHeld,
    setSpaceHeld,
    swatchOpen,
    setSwatchOpen,
    alignOpen,
    setAlignOpen,
    keys,
    matchKey,
    panButtons,
    menuButton,
    viewportRef,
    dragRef,
    pendingMoveRef,
    moveFrameRef,
    panCameraRef,
    zoomCommitRef,
    liveItemsRef,
    marqueeRectRef,
    marqueeSelRef,
    paintedSelRef,
    movingRef,
    rightPressRef,
    fileInputRef,
    railHoverRef,
    labelRef,
    docRef,
    selectedRef,
    historyRef,
    stepWith,
    cardsById,
    itemsById,
    notesByTitle,
    selectedItems,
    single,
    arrowsSelected,
    wallIndex,
    activeWall,
    commitIndex,
    addWall,
    importWallDocument,
    mergeWallItems,
    duplicateWall,
    moveWall,
    switchWall,
    handOffToColumn,
    setBackground,
    toggleRail,
    confirmDeleteWall,
    setItems,
    setCamera,
    onItemTextChange,
    onItemFinishEditing,
    onItemAutoSize,
    growItemRoom,
    rememberStickyColor,
    cropping,
    setCropping,
    applyCrop,
    turnSelection,
    growFrom,
    pasteCells,
    applyHistory,
    addItem,
    removeSelected,
    duplicateSelected,
    toggleLock,
    placeDerived,
    runImageOp,
    openCard,
    placeImageFiles,
    linkOpen,
    setLinkOpen,
    linkPickFor,
    setLinkPickFor,
    followLink,
    setItemLink,
    copyItemLink,
    startLinkPick,
    previewing,
    refreshPreview,
    addBookmark,
    pointerRef,
    pasteClip,
    cutSelected,
    copyStyle,
    pasteStyle,
    makeCards,
    searchKind,
    setSearchKind,
    framesOpen,
    setFramesOpen,
    exportOpen,
    setExportOpen,
    binOpen,
    setBinOpen,
    presenting,
    restoreDeleted,
    frameSelection,
    showFrame,
    cycleFrame,
    startPresenting,
    stopPresenting,
    stepPresenting,
    setFrameOrder,
    eraserMode,
    setEraserMode,
    penPresets,
    choosePenColor,
    choosePenWidth,
    pickPreset,
    collab,
    isReadOnly,
    tagNames,
    tagColors,
    tagSelection,
    untagSelection,
    gatherTags,
    addMindMap,
    addMapTopic,
    tidyMap,
    openItem,
    showItem,
    announcement
  }
}

export type WallDocument = ReturnType<typeof useWallDocument>
