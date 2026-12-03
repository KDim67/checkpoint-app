import { Play, Pause, X, Check, RotateCcw, SkipForward, Zap } from 'lucide-react'
import { TIMER_PRESETS, formatTime, durationMsFor, type TimerPreset } from './pomodoroTimer'
import type { FocusViewState } from './useFocusView'

export default function FocusActive({ focusView }: { focusView: FocusViewState }) {
  const {
    selectedTasks, preset, timeLeftMs, isRunning, focusSettings, distractions, focusSetPreset,
    focusStart, focusLogDistraction, handleToggleTimer, handleResetTimer, handleSkipTimer,
    handleCancelSession, handleToggleTaskDoneActive, progressPercent, projectedEnd, activeColor
  } = focusView
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, minHeight: 0, padding: 'var(--space-4)' }}>
      <div
        className="focus-panel"
        style={{
          width: '100%',
          maxWidth: '560px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 'var(--space-6)',
          padding: 'var(--space-6) var(--space-8)',
          background: 'var(--color-surface-1)',
          border: '1px solid var(--color-surface-offset)',
          borderRadius: 'var(--radius-xl)',
          boxShadow: 'var(--shadow-lg)',
          position: 'relative'
        }}
      >
        <div style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', borderBottom: '1px solid var(--color-surface-offset)', paddingBottom: 'var(--space-4)' }}>
          {/* locked while running so progress can't be nuked */}
          <div
            style={{ display: 'flex', gap: '4px', background: 'var(--color-surface-2)', padding: '3px', borderRadius: 'var(--radius-full)', border: '1px solid var(--color-surface-offset)', opacity: isRunning ? 0.6 : 1 }}
            title={isRunning ? 'Pause the timer to switch modes' : undefined}
          >
            {(Object.keys(TIMER_PRESETS) as TimerPreset[]).map(pKey => {
              const pConfig = TIMER_PRESETS[pKey]
              const isAct = preset === pKey
              const pColor = pKey === 'focus' ? 'var(--color-secondary)' : (pKey === 'short-break' ? 'var(--color-success)' : 'var(--color-accent-ai)')
              return (
                <button
                  key={pKey}
                  type="button"
                  disabled={isRunning}
                  aria-pressed={isAct}
                  onClick={() => {
                    focusSetPreset(pKey)
                    focusStart(durationMsFor(focusSettings, pKey))
                  }}
                  style={{
                    padding: '5px 12px',
                    fontSize: 'var(--text-xs)',
                    fontWeight: 'var(--weight-semibold)',
                    borderRadius: 'var(--radius-full)',
                    border: `1px solid ${isAct ? `color-mix(in srgb, ${pColor} 45%, transparent)` : 'transparent'}`,
                    background: isAct ? `color-mix(in srgb, ${pColor} 18%, transparent)` : 'transparent',
                    color: isAct ? pColor : 'var(--color-text-muted)',
                    cursor: isRunning ? 'not-allowed' : 'pointer',
                    whiteSpace: 'nowrap',
                    transition: 'background 150ms ease, color 150ms ease, border-color 150ms ease'
                  }}
                >
                  {pConfig.label}
                </button>
              )
            })}
          </div>

          <button
            onClick={handleCancelSession}
            className="focus-active-end"
            style={{
              background: 'transparent',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 10px',
              borderRadius: 'var(--radius-md)',
              fontSize: 'var(--text-xs)',
              fontWeight: 'var(--weight-medium)',
              transition: 'all 100ms ease'
            }}
          >
            <X size={13} />
            End Session
          </button>
        </div>

        <div className={isRunning ? 'focus-timer-ring-active' : undefined} style={{ position: 'relative', width: '268px', height: '268px', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '6px 0' }}>
          <svg width="268" height="268" style={{ transform: 'rotate(-90deg)', position: 'absolute', top: 0, left: 0 }}>
            <circle
              cx="134"
              cy="134"
              r="114"
              fill="transparent"
              stroke="var(--color-surface-offset)"
              strokeWidth="10"
            />
            <circle
              role="progressbar"
              aria-valuenow={Math.round(progressPercent)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Focus timer progress"
              cx="134"
              cy="134"
              r="114"
              fill="transparent"
              stroke={activeColor}
              strokeWidth="10"
              strokeDasharray={2 * Math.PI * 114}
              strokeDashoffset={2 * Math.PI * 114 * (1 - (progressPercent / 100))}
              strokeLinecap="round"
              style={{ transition: 'stroke-dashoffset 0.3s ease', filter: `drop-shadow(0 0 8px color-mix(in srgb, ${activeColor} 35%, transparent))` }}
            />
          </svg>

          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '6px', maxWidth: '184px', textAlign: 'center' }}>
            <span style={{
              fontSize: 'var(--text-2xs)',
              fontWeight: 'var(--weight-bold)',
              textTransform: 'uppercase',
              letterSpacing: 'var(--tracking-widest)',
              color: activeColor
            }}>
              {preset === 'focus' ? 'Focus Interval' : preset.replace('-', ' ')}
            </span>
            <span style={{
              fontFamily: 'var(--font-mono)',
              fontSize: '46px',
              fontWeight: 'var(--weight-bold)',
              color: 'var(--color-text-base)',
              letterSpacing: '-0.03em',
              fontVariantNumeric: 'tabular-nums',
              lineHeight: 1
            }}>
              {formatTime(timeLeftMs)}
            </span>
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', fontWeight: 'var(--weight-medium)', fontVariantNumeric: 'tabular-nums' }}>
              {isRunning
                ? (projectedEnd ? `ends ~${projectedEnd}` : 'In progress')
                : 'Paused'}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <button
            onClick={handleResetTimer}
            className="focus-active-control"
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '50%',
              background: 'var(--color-surface-2)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 120ms ease'
            }}
            title="Reset Interval"
          >
            <RotateCcw size={18} />
          </button>

          <button
            onClick={handleToggleTimer}
            className="focus-active-toggle"
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              background: activeColor,
              border: 'none',
              color: preset === 'focus' ? 'var(--color-text-inverted)' : '#ffffff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: `0 4px 14px color-mix(in srgb, ${activeColor} 28%, transparent)`,
              transition: 'all 150ms ease'
            }}
            title={isRunning ? 'Pause' : 'Resume'}
          >
            {isRunning ? <Pause size={24} fill="currentColor" /> : <Play size={24} fill="currentColor" style={{ marginLeft: '3px' }} />}
          </button>

          <button
            onClick={handleSkipTimer}
            className="focus-active-control"
            style={{
              width: '44px',
              height: '44px',
              borderRadius: '50%',
              background: 'var(--color-surface-2)',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transition: 'all 120ms ease'
            }}
            title="Skip Interval / Retrospective"
          >
            <SkipForward size={18} />
          </button>
        </div>

        {/* distraction tally: note it, keep going, review in the retro */}
        {preset === 'focus' && (
          <button
            onClick={focusLogDistraction}
            title="Log an interruption without breaking focus (press D)"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              padding: '5px 12px',
              borderRadius: 'var(--radius-full)',
              background: distractions > 0 ? 'var(--color-warning-muted)' : 'var(--color-surface-2)',
              border: `1px solid ${distractions > 0 ? 'color-mix(in srgb, var(--color-warning) 45%, transparent)' : 'var(--color-surface-offset)'}`,
              color: distractions > 0 ? 'var(--color-warning)' : 'var(--color-text-muted)',
              fontSize: 'var(--text-xs)',
              fontWeight: 'var(--weight-semibold)',
              cursor: 'pointer',
              marginTop: 'calc(-1 * var(--space-2))',
              transition: 'all var(--duration-fast) var(--ease-default)'
            }}
          >
            <Zap size={13} fill={distractions > 0 ? 'currentColor' : 'none'} />
            {distractions === 0
              ? 'Log a distraction'
              : `${distractions} distraction${distractions === 1 ? '' : 's'} logged`}
          </button>
        )}

        {/* hidden for breaks, no tasks to work */}
        {preset === 'focus' && (
          <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-2)', borderTop: '1px solid var(--color-surface-offset)', paddingTop: 'var(--space-4)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '4px' }}>
              <h4 style={{
                fontSize: 'var(--text-2xs)',
                fontWeight: 'var(--weight-bold)',
                color: 'var(--color-text-muted)',
                textTransform: 'uppercase',
                letterSpacing: 'var(--tracking-wide)',
                margin: 0
              }}>
                Current Focus Targets
              </h4>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-secondary)', fontWeight: 'var(--weight-bold)' }}>
                {selectedTasks.filter(t => t.status === 'done').length} / {selectedTasks.length} Done
              </span>
            </div>

            {selectedTasks.length === 0 ? (
              <div className="text-empty">
                No tasks selected for this session.
              </div>
            ) : (
              selectedTasks.map(task => {
                const isCompleted = task.status === 'done'
                return (
                  <div
                    key={task.id}
                    onClick={() => handleToggleTaskDoneActive(task)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 'var(--space-3)',
                      padding: 'var(--space-3)',
                      borderRadius: 'var(--radius-md)',
                      background: isCompleted ? 'var(--color-surface-offset)' : 'var(--color-surface-2)',
                      border: '1px solid var(--color-surface-offset)',
                      cursor: 'pointer',
                      opacity: isCompleted ? 0.6 : 1,
                      transition: 'all var(--duration-fast)'
                    }}
                  >
                    <div className={`focus-checkbox ${isCompleted ? 'checked' : ''}`}>
                      {isCompleted && <Check size={12} strokeWidth={3} />}
                    </div>
                    <span style={{
                      fontSize: 'var(--text-sm)',
                      fontWeight: 'var(--weight-medium)',
                      color: isCompleted ? 'var(--color-text-muted)' : 'var(--color-text-base)',
                      textDecoration: isCompleted ? 'line-through' : 'none'
                    }}>
                      {task.title}
                    </span>
                  </div>
                )
              })
            )}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', gap: 'var(--space-4)', fontSize: 'var(--text-2xs)', color: 'var(--color-text-faint)', paddingTop: 'var(--space-2)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><kbd className="focus-kbd">Space</kbd> {isRunning ? 'Pause' : 'Resume'}</span>
          {preset === 'focus' && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><kbd className="focus-kbd">D</kbd> Distraction</span>
          )}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}><kbd className="focus-kbd">R</kbd> Reset</span>
        </div>
      </div>
    </div>
  )
}
