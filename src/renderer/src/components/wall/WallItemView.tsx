/** cards render from the live item, so renames follow and deletions say so */

import React, { useCallback, useLayoutEffect, useRef, useState, useEffect } from 'react'
import { FileQuestion, FileText, Globe } from 'lucide-react'
import { fontSizeOf, inkNaturalSize, inkPath, SHAPE_TYPES, type ImageCrop, type TextAlign, type WallItem } from '../../../../shared/wallModel'
import { shapeOutline, shapeTextBox, textAlignOf } from '../../../../shared/wallShape'
import { cropFrame } from '../../../../shared/wallCrop'
import { GIF_PAUSE_ZOOM_THRESHOLD, isAnimatedGif } from '../../../../shared/wallImage'
import { fitTextSizeSoon, useFontLoads } from '../../lib/fitText'
import { getTextColorForBackground } from '../../lib/contrast'
import type { Item, NoteMetadata } from '../../../../shared/types'
import { parseWallLink } from '../../../../shared/wallLink'
import WallRichText from './WallRichText'
import WallRichEditor from './WallRichEditor'
import WallCodeBlock from './WallCodeBlock'
import WallImageCrop from './WallImageCrop'
import type { Side } from '../../../../shared/wallGrow'
import type { TopicPlace } from '../../../../shared/wallMindMap'
import { HIGHLIGHT_OPACITY } from '../../../../shared/wallInk'
import { fontCssFamily } from './wallButtons'
import { SkeletonLines } from '../ui/Skeleton'

const PRIORITY_LABEL: Record<number, string> = { 1: 'Low', 2: 'Med', 3: 'High' }

const FIT_FONT_MIN = 8

/** shrinks to fit instead of clipping the last lines, never past its size; set on the element, no re-render */
function FittedText({ text, width, height, base, min = FIT_FONT_MIN, color, align = 'left', middle = false, fontFamily, onNeedRoom }: {
  text?: string
  width: number
  height: number
  base: number
  /** how small the words may go; the same as base when a size has been chosen, so it holds */
  min?: number
  color: string
  align?: TextAlign
  /** down the middle as well, the way a shape holds its words */
  middle?: boolean
  fontFamily?: string
  /** they will not shrink any further and still overflow: the pixels the box is short by */
  onNeedRoom?: (extra: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const fontLoads = useFontLoads()

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    return fitTextSizeSoon(el, base, min, ({ over }) => {
      if (over > 0) onNeedRoom?.(over)
    })
  }, [text, width, height, base, min, onNeedRoom, fontLoads])

  return (
    <div ref={ref} style={{
      display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden',
      color, lineHeight: 1.45, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
      textAlign: align,
      fontFamily: fontFamily || 'var(--font-sans)'
    }}>
      {/* auto margins centre it, and give way to the top once the words overflow */}
      <div style={middle ? { marginTop: 'auto', marginBottom: 'auto' } : undefined}>
        {text ? <WallRichText text={text} /> : <span style={{ opacity: 0.45 }}>Double-click to write</span>}
      </div>
    </div>
  )
}

/** as tall as its words: dragging it wider reflows them and the box follows */
function TextBox({ item, style, onAutoSize }: {
  item: WallItem
  style: React.CSSProperties
  onAutoSize?: (id: string, height: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const fontLoads = useFontLoads()

  useLayoutEffect(() => {
    // the words' own height, not the stored box around them
    const height = ref.current?.offsetHeight
    if (height && onAutoSize) onAutoSize(item.id, height)
  }, [item.id, item.text, item.width, onAutoSize, fontLoads])

  return (
    <div ref={ref} style={{ ...style, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
      {item.text ? <WallRichText text={item.text} /> : <span style={{ opacity: 0.4 }}>Double-click to write</span>}
    </div>
  )
}

function WallImageItem({
  item,
  base,
  zoom,
  cropping
}: {
  item: WallItem
  base: React.CSSProperties
  zoom?: number
  cropping?: boolean
}) {
  const [reloadKey, setReloadKey] = useState(0)
  const [loadError, setLoadError] = useState(false)
  const [inView, setInView] = useState(true)
  const containerRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const isGif = isAnimatedGif(item)
  const isZoomedOut = zoom !== undefined && zoom < GIF_PAUSE_ZOOM_THRESHOLD
  const shouldPause = isGif && !cropping && (!inView || isZoomedOut)

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ filename: string }>).detail
      if (detail?.filename === item.ref) {
        setLoadError(false)
        setReloadKey(k => k + 1)
      }
    }
    window.addEventListener('collab-asset-received', handler)
    return () => window.removeEventListener('collab-asset-received', handler)
  }, [item.ref])

  useEffect(() => {
    if (!isGif) return
    if (typeof IntersectionObserver === 'undefined') return

    const el = containerRef.current
    if (!el) return

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          setInView(entry.isIntersecting)
        }
      },
      { rootMargin: '100px' }
    )

    observer.observe(el)
    return () => observer.disconnect()
  }, [isGif, item.ref])

  const syncFrozenFrame = useCallback(() => {
    const img = imgRef.current
    const canvas = canvasRef.current
    if (!img || !canvas || !img.naturalWidth || !img.naturalHeight) return

    if (canvas.width !== img.naturalWidth || canvas.height !== img.naturalHeight) {
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
    }
    const ctx = canvas.getContext('2d')
    if (ctx) {
      try {
        ctx.drawImage(img, 0, 0)
      } catch {
        // Tainted canvas defensive catch
      }
    }
  }, [])

  useLayoutEffect(() => {
    if (shouldPause) {
      syncFrozenFrame()
    }
  }, [shouldPause, syncFrozenFrame])

  if (loadError) {
    return (
      <div
        className="wall-paper"
        style={{
          ...base,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 'var(--space-1)',
          background: 'var(--color-surface-2)',
          border: '1px dashed var(--color-surface-offset)',
          borderRadius: 'var(--radius-sm)',
          color: 'var(--color-text-faint)',
          fontSize: '11px',
          padding: 'var(--space-2)',
          textAlign: 'center'
        }}
      >
        <span style={{ fontSize: '18px' }}>🖼️</span>
        <span style={{ fontWeight: 'var(--weight-semibold)', color: 'var(--color-text-muted)' }}>
          {item.text || 'Syncing image...'}
        </span>
        <span style={{ fontSize: '10px', opacity: 0.7 }}>Transferring via WebRTC</span>
      </div>
    )
  }

  if (!isGif && !item.crop) {
    return (
      <img
        key={reloadKey}
        className="wall-paper"
        src={`checkpoint-media://${item.ref}?w=${Math.round(item.width * 2)}&k=${reloadKey}`}
        alt={item.text || 'Wall image'}
        draggable={false}
        decoding="async"
        onError={() => setLoadError(true)}
        onLoad={() => setLoadError(false)}
        style={{
          ...base,
          objectFit: 'cover',
          borderRadius: 'var(--radius-sm)',
          boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
          display: 'block'
        }}
      />
    )
  }

  const elementStyle: React.CSSProperties = item.crop
    ? { position: 'absolute', ...cropFrame(item.crop), maxWidth: 'none', objectFit: 'fill' }
    : { width: '100%', height: '100%', objectFit: 'cover' }

  return (
    <div
      ref={containerRef}
      data-wall-gif={isGif || undefined}
      data-wall-gif-paused={isGif && shouldPause ? 'true' : undefined}
      style={{
        ...base,
        position: 'relative',
        overflow: 'hidden',
        borderRadius: 'var(--radius-sm)',
        boxShadow: '0 2px 8px rgba(0,0,0,0.3)'
      }}
    >
      <img
        ref={imgRef}
        key={reloadKey}
        className="wall-paper"
        src={`checkpoint-media://${item.ref}?w=${Math.round((item.width / (item.crop?.w ?? 1)) * 2)}&k=${reloadKey}`}
        alt={item.text || 'Wall image'}
        draggable={false}
        decoding="async"
        onError={() => setLoadError(true)}
        onLoad={() => {
          setLoadError(false)
          if (shouldPause) syncFrozenFrame()
        }}
        style={{
          ...elementStyle,
          display: shouldPause ? 'none' : 'block'
        }}
      />
      {isGif && (
        <canvas
          ref={canvasRef}
          className="wall-paper"
          data-wall-gif-canvas
          style={{
            ...elementStyle,
            display: shouldPause ? 'block' : 'none'
          }}
        />
      )}
    </div>
  )
}

interface Props {
  item: WallItem
  /** when the referenced card still exists */
  card?: Item
  /** for doc items */
  note?: NoteMetadata
  /** canvas-driven so only one item edits at a time */
  editing: boolean
  onTextChange: (id: string, text: string) => void
  onFinishEditing: () => void
  /** a bookmark whose page main is still reading */
  previewing?: boolean
  /** a text box reporting the height of its words */
  onAutoSize?: (id: string, height: number) => void
  /** Tab while writing, the next item beside this one */
  onGrow?: (id: string, side: Side) => void
  /** board tag colours by lowercased name, for the chips on a sticky */
  tagColors?: Map<string, string>
  /** Tab and Enter in a mind map topic */
  onMapTopic?: (id: string, place: TopicPlace) => void
  /** a sticky being written in has run out of room for its words */
  onNeedRoom?: (id: string, extra: number) => void
  /** this image is being cropped */
  cropping?: boolean
  /** the camera's zoom, given only to the picture being cropped */
  zoom?: number
  /** the window to keep, or null to leave the picture as it was */
  onCrop?: (id: string, crop: ImageCrop | null) => void
}

function WallItemView({ item, card, note, editing, onTextChange, onFinishEditing, previewing, onAutoSize, onGrow, tagColors, onMapTopic, onNeedRoom, cropping, zoom, onCrop }: Props) {
  const onNext = onGrow && ((side: Side) => onGrow(item.id, side))
  // a topic grows its map from the keyboard instead, Tab under it and Enter beside it
  const topicKeys = item.map && onMapTopic
    ? { onChild: () => onMapTopic(item.id, 'child'), onSibling: () => onMapTopic(item.id, 'sibling') }
    : {}
  const itemFont = fontCssFamily(item.font)
  const base: React.CSSProperties = {
    width: '100%',
    height: '100%',
    boxSizing: 'border-box',
    overflow: editing ? 'visible' : 'hidden'
  }

  if (item.kind === 'code') {
    return <WallCodeBlock item={item} editing={editing} onTextChange={onTextChange} onFinishEditing={onFinishEditing} />
  }

  if (item.kind === 'note') {
    const bg = item.color || '#f6c453'
    const tags = item.tags ?? []
    const noteFont = fontSizeOf(item)
    // a size that was chosen holds and the sticky grows to it; left to fit the box, the words shrink instead
    const noteFloor = item.fontSize === undefined ? FIT_FONT_MIN : noteFont
    return (
      <div className="wall-paper" style={{
        ...base,
        background: bg,
        overflow: editing ? 'visible' : 'hidden',
        borderRadius: '2px',
        // the shadow makes it read as paper, not the colour
        boxShadow: '0 2px 6px rgba(0,0,0,0.28)',
        padding: '12px',
        // the words take the room the tags leave
        display: 'flex',
        flexDirection: 'column',
        gap: tags.length > 0 ? '6px' : undefined
      }}>
        <div style={{ flex: 1, minHeight: 0 }}>
          {editing ? (
            <WallRichEditor
              value={item.text ?? ''}
              onChange={text => onTextChange(item.id, text)}
              onFinish={onFinishEditing}
              onNext={item.map ? undefined : onNext}
              {...topicKeys}
              fitBase={noteFont}
              fitMin={noteFloor}
              onNeedRoom={extra => onNeedRoom?.(item.id, extra)}
              boxSize={noteFont}
              boxAlign={textAlignOf(item)}
              style={{
                width: '100%', height: '100%', overflow: 'hidden',
                color: '#1a1a1a', textAlign: textAlignOf(item),
                fontFamily: itemFont, fontSize: `${noteFont}px`, lineHeight: 1.45
              }}
            />
          ) : (
            <FittedText
              text={item.text}
              width={item.width}
              height={item.height - (tags.length > 0 ? 28 : 0)}
              base={noteFont}
              min={noteFloor}
              onNeedRoom={item.fontSize === undefined ? undefined : extra => onNeedRoom?.(item.id, extra)}
              color="#1a1a1a"
              align={textAlignOf(item)}
              fontFamily={itemFont}
            />
          )}
        </div>
        {tags.length > 0 && (
          <div className="wall-tag-row">
            {tags.map(tag => (
              <span key={tag} className="wall-tag-chip" title={tag}>
                <span className="wall-tag-dot" style={{ background: tagColors?.get(tag.toLowerCase()) ?? 'rgba(0, 0, 0, 0.35)' }} />
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    )
  }

  if (item.kind === 'text') {
    // one style for writing and reading, or the box jumps when editing ends
    const textStyle: React.CSSProperties = {
      color: item.color || 'var(--color-text-base)', textAlign: textAlignOf(item),
      fontFamily: itemFont, fontSize: `${fontSizeOf(item)}px`, fontWeight: 600, lineHeight: 1.3
    }
    return (
      <div style={base}>
        {editing ? (
          <WallRichEditor
            value={item.text ?? ''}
            onChange={text => onTextChange(item.id, text)}
            onFinish={onFinishEditing}
            onNext={item.map ? undefined : onNext}
            {...topicKeys}
            onHeight={height => onAutoSize?.(item.id, height)}
            boxSize={fontSizeOf(item)}
            boxAlign={textAlignOf(item)}
            style={{ ...textStyle, display: 'block', width: '100%', height: '100%', overflow: 'hidden' }}
          />
        ) : (
          <TextBox item={item} style={textStyle} onAutoSize={onAutoSize} />
        )}
      </div>
    )
  }

  // words in an outline; the fill picks the letters' colour, so either theme reads
  if (item.kind === 'shape') {
    const outline = item.shape ?? SHAPE_TYPES[0]
    const fill = item.color
    const color = fill ? getTextColorForBackground(fill) : 'var(--color-text-base)'
    const room = shapeTextBox(outline)
    const shapeFont = fontSizeOf(item)
    return (
      <div style={{ ...base, position: 'relative', overflow: 'visible' }}>
        {/* the item's own box as viewBox, so rounded corners stay round when it's stretched */}
        <svg
          aria-hidden
          width="100%"
          height="100%"
          viewBox={`0 0 ${item.width} ${item.height}`}
          style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
        >
          <path
            d={shapeOutline(outline, item.width, item.height, item.radius)}
            strokeWidth={2}
            strokeLinejoin="round"
            // presentation attributes can't read CSS variables, style can
            style={{
              fill: fill || 'var(--color-surface-1)',
              // the fill alone goes see-through, the border and the words stay readable
              fillOpacity: item.opacity,
              stroke: item.borderColor || (fill ? 'rgba(0, 0, 0, 0.25)' : 'var(--color-text-muted)')
            }}
          />
        </svg>
        <div style={{ position: 'absolute', top: `${room.top}%`, right: `${room.right}%`, bottom: `${room.bottom}%`, left: `${room.left}%`, overflow: editing ? 'visible' : 'hidden' }}>
          {editing ? (
            <WallRichEditor
              value={item.text ?? ''}
              onChange={text => onTextChange(item.id, text)}
              onFinish={onFinishEditing}
              onNext={item.map ? undefined : onNext}
              {...topicKeys}
              fitBase={shapeFont}
              fitMin={FIT_FONT_MIN}
              boxSize={shapeFont}
              boxAlign={textAlignOf(item)}
              style={{
                width: '100%', height: '100%', overflow: 'hidden',
                color, textAlign: textAlignOf(item),
                fontFamily: itemFont, fontSize: `${shapeFont}px`, lineHeight: 1.45
              }}
            />
          ) : (
            <FittedText text={item.text} width={item.width} height={item.height} base={shapeFont} color={color} align={textAlignOf(item)} middle fontFamily={itemFont} />
          )}
        </div>
      </div>
    )
  }

  // outline rendered in vector SVG; title bar rendered here
  if (item.kind === 'frame') {
    const stroke = item.color || 'var(--color-surface-elevated)'
    return (
      <div style={{ position: 'relative', width: '100%', height: '100%', pointerEvents: 'auto' }}>
        <div style={{
          position: 'absolute', bottom: 0, left: '12px',
          maxWidth: 'calc(100% - 24px)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          pointerEvents: 'auto', cursor: 'grab'
        }}>
          {editing ? (
            <input
              autoFocus
              value={item.text ?? ''}
              onChange={e => onTextChange(item.id, e.target.value)}
              onBlur={onFinishEditing}
              onKeyDown={e => { if (e.key === 'Escape' || e.key === 'Enter') onFinishEditing() }}
              style={{
                width: '100%',
                border: 'none', outline: 'none', background: 'transparent',
                color: stroke, fontFamily: 'var(--font-sans)', fontSize: '13px', fontWeight: 600
              }}
            />
          ) : (
            <span style={{ color: stroke, fontSize: '13px', fontWeight: 600 }}>
              {item.text || 'Frame'}
            </span>
          )}
        </div>
      </div>
    )
  }

  // by title, rendered from live metadata so it's never stale
  if (item.kind === 'doc') {
    if (!note) {
      return (
        <div style={{
          ...base,
          display: 'flex', alignItems: 'center', gap: 'var(--space-2)',
          padding: 'var(--space-3)',
          background: 'var(--color-surface-2)',
          border: '1px dashed var(--color-surface-offset)',
          borderRadius: 'var(--radius-md)',
          color: 'var(--color-text-faint)', fontSize: 'var(--text-xs)'
        }}>
          <FileQuestion size={14} />
          This note no longer exists
        </div>
      )
    }
    return (
      <div className="wall-paper" style={{
        ...base,
        display: 'flex', flexDirection: 'column', gap: '6px',
        padding: 'var(--space-3)',
        background: 'var(--color-surface-1)',
        border: `1px solid ${item.color || 'var(--color-surface-offset)'}`,
        borderLeft: `3px solid ${item.color || 'var(--color-secondary)'}`,
        borderRadius: 'var(--radius-md)',
        boxShadow: '0 2px 8px rgba(0,0,0,0.25)'
      }}>
        <div className="row-6px">
          <FileText size={12} className="icon-faint" />
          <span style={{
            fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-medium)',
            color: 'var(--color-text-base)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
          }}>
            {note.title}
          </span>
        </div>
        <span style={{
          fontSize: '11px', color: 'var(--color-text-muted)', lineHeight: 1.45,
          display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden'
        }}>
          {note.excerpt || 'Empty note'}
        </span>
      </div>
    )
  }

  // a pasted page; the whole card is its link, so it wears no chip
  if (item.kind === 'bookmark') {
    const link = parseWallLink(item.link)
    const host = link?.type === 'url' ? link.host : ''
    return (
      <div className="wall-paper" style={{
        ...base,
        display: 'flex', flexDirection: 'column',
        background: 'var(--color-surface-1)',
        border: `1px solid ${item.color || 'var(--color-surface-offset)'}`,
        borderRadius: 'var(--radius-md)',
        boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
        overflow: 'hidden'
      }}>
        {item.previewImage && (
          <div style={{
            width: '100%', height: '110px', overflow: 'hidden', flexShrink: 0,
            background: 'var(--color-surface-offset)', borderBottom: '1px solid var(--color-surface-offset)'
          }}>
            <img
              src={`checkpoint-media://${item.previewImage}`}
              alt=""
              draggable={false}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          </div>
        )}
        <div style={{
          padding: 'var(--space-3)',
          display: 'flex', flexDirection: 'column', gap: '6px',
          flex: 1, minHeight: 0
        }}>
          <div className="row-6px">
            {item.ref ? (
              <img
                src={`checkpoint-media://${item.ref}`}
                alt=""
                width={14}
                height={14}
                draggable={false}
                style={{ flexShrink: 0, borderRadius: '3px', objectFit: 'contain' }}
              />
            ) : (
              <Globe size={14} className="icon-faint" style={{ flexShrink: 0 }} />
            )}
            <span className="truncate" style={{ fontSize: '11px', color: 'var(--color-text-faint)' }}>
              {host}
            </span>
          </div>
          <span style={{
            fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-medium)',
            color: 'var(--color-text-base)', lineHeight: 1.35, wordBreak: 'break-word',
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden'
          }}>
            {item.text || host}
          </span>
          {previewing ? (
            <SkeletonLines label="Fetching the page" lines={2} />
          ) : item.summary && (
            <span style={{
              fontSize: '11px', color: 'var(--color-text-muted)', lineHeight: 1.45,
              display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden'
            }}>
              {item.summary}
            </span>
          )}
        </div>
      </div>
    )
  }

  // ink
  if (item.kind === 'ink') {
    const natural = inkNaturalSize(item)
    return (
      <svg
        width="100%"
        height="100%"
        // the drawn box as viewBox, so resizing scales instead of cropping
        viewBox={`0 0 ${natural.width} ${natural.height}`}
        preserveAspectRatio="none"
        style={{ display: 'block', overflow: 'visible', pointerEvents: 'none' }}
      >
        {/* fat invisible hit path; a stroke's empty box would swallow drags meant for items under it */}
        <path
          d={inkPath(item)}
          fill="none"
          stroke="transparent"
          strokeWidth={(item.strokeWidth ?? 4) + 14}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ pointerEvents: 'stroke' }}
        />
        <path
          d={inkPath(item)}
          fill="none"
          opacity={item.highlight ? HIGHLIGHT_OPACITY : undefined}
          stroke={item.color || 'var(--color-text-base)'}
          strokeWidth={item.strokeWidth ?? 4}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }

  if (item.kind === 'image') {
    return (
      <>
        <WallImageItem item={item} base={base} zoom={zoom} cropping={cropping} />
        {cropping && onCrop && (
          <WallImageCrop
            item={item}
            zoom={zoom ?? 1}
            onApply={crop => onCrop(item.id, crop)}
            onCancel={() => onCrop(item.id, null)}
          />
        )}
      </>
    )
  }

  // referenced, never copied: a deleted card leaves a marker
  if (!card) {
    return (
      <div style={{
        ...base,
        display: 'flex', alignItems: 'center', gap: 'var(--space-2)',
        padding: 'var(--space-3)',
        background: 'var(--color-surface-2)',
        border: '1px dashed var(--color-surface-offset)',
        borderRadius: 'var(--radius-md)',
        color: 'var(--color-text-faint)', fontSize: 'var(--text-xs)'
      }}>
        <FileQuestion size={14} />
        This card no longer exists
      </div>
    )
  }

  return (
    <div className="wall-paper" style={{
      ...base,
      display: 'flex', flexDirection: 'column', gap: '6px',
      padding: 'var(--space-3)',
      background: 'var(--color-surface-1)',
      border: `1px solid ${item.color || 'var(--color-surface-offset)'}`,
      borderLeft: `3px solid ${item.color || 'var(--color-primary)'}`,
      borderRadius: 'var(--radius-md)',
      boxShadow: '0 2px 8px rgba(0,0,0,0.25)'
    }}>
      <span style={{
        fontSize: 'var(--text-sm)', fontWeight: 'var(--weight-medium)',
        color: 'var(--color-text-base)', lineHeight: 1.35,
        display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden'
      }}>
        {card.title}
      </span>

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: 'auto' }}>
        <span style={{
          fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.05em',
          color: 'var(--color-text-faint)', fontFamily: 'var(--font-mono)'
        }}>
          {card.status}
        </span>
        {card.priority > 0 && (
          <span style={{
            fontSize: '10px', padding: '1px 5px', borderRadius: '3px',
            background: 'var(--color-surface-offset)', color: 'var(--color-text-muted)'
          }}>
            {PRIORITY_LABEL[card.priority]}
          </span>
        )}
        {(card.tags ?? []).slice(0, 2).map(t => (
          <span key={t.id} style={{
            fontSize: '10px', padding: '1px 5px', borderRadius: '3px',
            background: `${t.color}22`, color: t.color
          }}>
            {t.name}
          </span>
        ))}
      </div>
    </div>
  )
}

// memoised so a drag re-renders only the moved items
export default React.memo(WallItemView)
