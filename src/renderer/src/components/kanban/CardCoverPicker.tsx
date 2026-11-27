import ColorPicker from '../ui/ColorPicker'

export type CardCover = { type: 'color' | 'image'; value: string; size?: 'header' | 'full' }

export default function CardCoverPicker({ cover, onChange }: { cover: CardCover | null; onChange: (next: CardCover | null) => void }) {
  return (
    <div className="col-sm">
      <span className="label-caps">
        Cover Color & Mode
      </span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        {/* header strip vs full background */}
        {cover && cover.type === 'color' && (
          <div style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: '3px',
            padding: '3px',
            background: 'var(--color-surface-1)',
            border: '1px solid var(--color-surface-offset)',
            borderRadius: 'var(--radius-md)'
          }}>
            <button
              type="button"
              onClick={() => {
                const nextCover = { ...cover, size: 'header' as const }
                onChange(nextCover)
              }}
              style={{
                padding: '5px 8px',
                borderRadius: 'var(--radius-sm)',
                fontSize: 'var(--text-xs)',
                fontWeight: cover.size !== 'full' ? 'var(--weight-semibold)' : 'var(--weight-medium)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                background: cover.size !== 'full' ? 'var(--color-surface-elevated)' : 'transparent',
                color: cover.size !== 'full' ? 'var(--color-text-base)' : 'var(--color-text-muted)',
                border: cover.size !== 'full' ? '1px solid var(--color-surface-offset)' : '1px solid transparent',
                boxShadow: cover.size !== 'full' ? 'var(--shadow-sm)' : 'none'
              }}
            >
              <div style={{ width: '12px', height: '10px', borderRadius: '2px', border: '1px solid currentColor', display: 'flex', flexDirection: 'column' }}>
                <div style={{ height: '4px', background: 'currentColor' }} />
              </div>
              <span>Header</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const nextCover = { ...cover, size: 'full' as const }
                onChange(nextCover)
              }}
              style={{
                padding: '5px 8px',
                borderRadius: 'var(--radius-sm)',
                fontSize: 'var(--text-xs)',
                fontWeight: cover.size === 'full' ? 'var(--weight-semibold)' : 'var(--weight-medium)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                background: cover.size === 'full' ? 'var(--color-surface-elevated)' : 'transparent',
                color: cover.size === 'full' ? 'var(--color-text-base)' : 'var(--color-text-muted)',
                border: cover.size === 'full' ? '1px solid var(--color-surface-offset)' : '1px solid transparent',
                boxShadow: cover.size === 'full' ? 'var(--shadow-sm)' : 'none'
              }}
            >
              <div style={{ width: '12px', height: '10px', borderRadius: '2px', background: 'currentColor' }} />
              <span>Full Card</span>
            </button>
          </div>
        )}

        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center', minHeight: '32px' }}>
          {['none', '#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#a855f7', '#ec4899'].map(color => {
            const isSelected = color === 'none' ? !cover : (cover?.type === 'color' && cover.value === color)
            return (
              <button
                key={color}
                type="button"
                onClick={() => {
                  if (color === 'none') {
                    onChange(null)
                  } else {
                    const size = cover?.size || 'header'
                    const nextCover = { type: 'color' as const, value: color, size }
                    onChange(nextCover)
                  }
                }}
                style={{
                  width: '20px',
                  height: '20px',
                  borderRadius: '5px',
                  background: color === 'none' ? 'var(--color-surface-1)' : color,
                  border: isSelected
                    ? '2px solid var(--color-text-base)'
                    : (color === 'none' ? '1px dashed var(--color-text-muted)' : '1px solid rgba(255,255,255,0.12)'),
                  boxShadow: isSelected ? '0 0 0 1px var(--color-surface-2)' : 'none',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--color-text-muted)',
                  fontSize: 'var(--text-xs)'
                }}
                title={color === 'none' ? 'No Cover' : color}
              >
                {color === 'none' && '×'}
              </button>
            )
          })}
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            paddingLeft: '8px',
            marginLeft: '2px',
            borderLeft: '1px solid var(--color-surface-offset)'
          }}>
            <ColorPicker
              value={cover?.type === 'color' ? cover.value : ''}
              onLiveDomUpdate={col => {
                const banner = document.getElementById('card-modal-cover-banner')
                if (banner) banner.style.backgroundColor = col
              }}
              onCommit={col => {
                if (col) {
                  const size = cover?.size || 'header'
                  const nextCover = { type: 'color' as const, value: col, size }
                  onChange(nextCover)
                } else {
                  onChange(null)
                }
              }}
              swatchSize={20}
              hexInputWidth={62}
              title="Custom Cover Hexcode"
            />
          </div>
        </div>
      </div>
    </div>
  )
}
