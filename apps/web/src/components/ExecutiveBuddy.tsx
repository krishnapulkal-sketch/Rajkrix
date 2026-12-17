import { useEffect, useState } from 'react';
import { useApp } from '../store';
import { ExecWalker } from './ExecWalker';

const PAGE_TIPS: Record<string, string[]> = {
  briefing: [
    'Hover any briefing card to Resolve, Snooze, or Expand!',
    'Press ⌘K anytime to jump pages or run a quick Spur.',
  ],
  chat: [
    'Try switching Spur between Advisor and Devil\'s Advocate!',
    'Hover a contact name like David Miller for an instant Mini-Dossier.',
  ],
  practice: [
    'Deploy words like "Mitigate" or "Contingency" in the Simulator!',
    'Click any option to see my reaction — aim for a 100% streak!',
  ],
  dashboard: [
    'Click any of the 4 KPI cards above to open its live slide-over preview.',
    'Click any status pill in the bottom Health Bar to run a 1-click test.',
  ],
  commitments: [
    'Use C (Confirm), E (Edit), or X (Dismiss) for rapid keyboard triage!',
    'Click "Source" on any AI reminder to inspect the transcript snippet.',
  ],
  contacts: [
    'Select multiple rows to bring up the floating bulk-action bar!',
  ],
  integrations: [
    'Click any Connected integration to open its focused Manage drawer.',
  ],
  settings: [
    'Toggles auto-save right away — text fields show a floating Save bar.',
  ],
};

/**
 * Interactive floating Chief-of-Staff companion character:
 * - Eyes track mouse cursor smoothly across the viewport
 * - Click / poke triggers playful reactions & context-aware tips bubble
 * - Reacts visually while workspace syncing is active
 */
export default function ExecutiveBuddy() {
  const { state, dispatch } = useApp();

  const [bubbleOpen, setBubbleOpen] = useState(false);
  const [reaction, setReaction] = useState<'idle' | 'happy' | 'spin' | 'sync'>('idle');
  const [tipIndex, setTipIndex] = useState(0);
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    if (state.syncing) {
      setReaction('sync');
    } else if (reaction === 'sync') {
      setReaction('happy');
      const id = window.setTimeout(() => setReaction('idle'), 1400);
      return () => window.clearTimeout(id);
    }
  }, [state.syncing, reaction]);

  const tips = PAGE_TIPS[state.page] ?? ['Click me for tips, or press ⌘K to launch anything!'];
  const currentTip = state.syncing
    ? state.syncLabel || 'Synchronizing workspace data…'
    : tips[tipIndex % tips.length];

  const handlePoke = () => {
    setBubbleOpen(prev => !prev);
    setTipIndex(i => i + 1);
    setReaction(prev => (prev === 'happy' ? 'spin' : 'happy'));
    window.setTimeout(() => setReaction(state.syncing ? 'sync' : 'idle'), 900);
  };

  if (minimized) {
    return (
      <button
        type="button"
        className="buddy-minimized-pill"
        onClick={() => {
          setMinimized(false);
          setReaction('happy');
          window.setTimeout(() => setReaction('idle'), 900);
        }}
        title="Wake Prep Buddy"
      >
        <span className="epistemic-pulse" />
        <span>Prep Buddy</span>
      </button>
    );
  }

  return (
    <div className="buddy-dock">
      {bubbleOpen && (
        <div className="buddy-bubble">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 11, fontWeight: 800, color: 'var(--indigo)', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
              Prep Buddy
            </span>
            <button
              type="button"
              onClick={() => {
                setBubbleOpen(false);
                setMinimized(true);
              }}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 11 }}
              title="Minimize"
            >
              Hide
            </button>
          </div>

          <div style={{ fontSize: 12.5, color: 'var(--text-primary)', lineHeight: 1.45, marginBottom: 10 }}>
            {currentTip}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              style={{ fontSize: 11, padding: '4px 9px' }}
              onClick={() => {
                setBubbleOpen(false);
                dispatch({ type: 'SET_PAGE', page: 'practice' });
              }}
            >
              🎯 Quiz &amp; Sim
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ fontSize: 11, padding: '4px 9px' }}
              onClick={() => {
                setBubbleOpen(false);
                dispatch({ type: 'SET_COMMAND_PALETTE', open: true });
              }}
            >
              ⌘K Search
            </button>
          </div>
        </div>
      )}

      <button
        type="button"
        className={`buddy-button reaction-${reaction}`}
        onClick={handlePoke}
        aria-label="Interactive ExecWalker Companion"
        title="Click your Executive Buddy for quick actions & tips!"
      >
        <ExecWalker
          size={58}
          fps={reaction === 'sync' ? 16 : reaction === 'happy' ? 15 : 10}
          interactive={false}
        />
      </button>
    </div>
  );
}

