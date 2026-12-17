// Toast notification system with optional Undo action support
import { useApp } from './store';

const ICONS: Record<string, string> = { success: '✓', error: '✗', info: 'ℹ' };
const COLORS: Record<string, string> = {
  success: 'var(--emerald)',
  error: 'var(--rose)',
  info: 'var(--indigo)',
};

export default function ToastArea() {
  const { state, dispatch } = useApp();
  return (
    <div className="toast-area">
      {state.toasts.map(t => (
        <div key={t.id} className="toast">
          <span style={{ color: COLORS[t.type], fontSize: 15, flexShrink: 0, fontWeight: 700 }}>
            {t.icon || ICONS[t.type]}
          </span>
          <span style={{ flex: 1, fontSize: 12.5 }}>{t.message}</span>
          {t.actionLabel && t.onAction && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                t.onAction?.();
                dispatch({ type: 'REMOVE_TOAST', id: t.id });
              }}
            >
              {t.actionLabel}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Dismiss notification"
            onClick={() => dispatch({ type: 'REMOVE_TOAST', id: t.id })}
            style={{ minWidth: 44 }}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
