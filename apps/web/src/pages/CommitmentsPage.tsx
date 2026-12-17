import { useEffect, useState } from 'react';
import { remindersApi } from '../api';
import type { Reminder } from '../api';
import { useApp, useToast } from '../store';
import { ExecDuo } from '../components/ExecDuo';
import { EntityText } from '../components/EntityText';
import { Button, Card, Chip, EmptyState, Input, Row, Skeleton } from '../components/clay';
import { EditIcon } from '../components/Icons';

const DEMO: Reminder[] = [
  {
    id: 'c1',
    owner_name: 'You',
    description: 'Prepare quarterly security audit report for David Miller',
    responsible_person: 'You',
    due_date: new Date(Date.now() + 345_600_000).toISOString(),
    status: 'pending',
    is_confirmed: false,
    epistemic_class: 'model_inference',
    commitment_type: 'reminder',
    source_excerpt: 'David mentioned needing the Q4 SOC2 audit pack signed off before next Tuesday.',
    created_at: '',
  },
  {
    id: 'c2',
    owner_name: 'You',
    description: 'Follow up on API integration status with backend engineering team',
    responsible_person: 'You',
    due_date: new Date(Date.now() + 172_800_000).toISOString(),
    status: 'pending',
    is_confirmed: false,
    epistemic_class: 'direct_fact',
    commitment_type: 'reminder',
    source_excerpt: 'Transcript [14:22]: "I will check staging token rotation with backend engineering."',
    created_at: '',
  },
  {
    id: 'c3',
    owner_name: 'Sarah Chen',
    description: 'Share updated roadmap slides with Sarah Chen before EOD Thursday',
    responsible_person: 'Sarah Chen',
    due_date: new Date(Date.now() + 86_400_000).toISOString(),
    status: 'pending',
    is_confirmed: false,
    epistemic_class: 'model_inference',
    commitment_type: 'deliverable',
    source_excerpt: 'Requested clean roadmap slides for Legal & Board alignment review.',
    created_at: '',
  },
];

function fmt(iso?: string) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return iso;
  }
}

function isOverdue(iso?: string) {
  return iso ? new Date(iso).getTime() < Date.now() : false;
}

export default function CommitmentsPage() {
  const { dispatch } = useApp();
  const toast = useToast();

  const [items, setItems] = useState<Reminder[]>([]);
  const [filter, setFilter] = useState<'unconfirmed' | 'overdue' | 'all' | 'completed'>('unconfirmed');
  const [loading, setLoading] = useState(false);

  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [sourcePopoverId, setSourcePopoverId] = useState<string | null>(null);

  const loadData = () => {
    setLoading(true);
    dispatch({ type: 'SET_SYNCING', value: true, label: 'Refreshing reminders…' });
    remindersApi
      .list()
      .then(c => setItems(c ?? []))
      .catch(() => setItems(DEMO))
      .finally(() => {
        setLoading(false);
        dispatch({ type: 'SET_SYNCING', value: false });
      });
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unconfirmedItems = items.filter(c => !c.is_confirmed);
  const overdueItems = items.filter(c => isOverdue(c.due_date) && c.status !== 'completed');
  const completedItems = items.filter(c => c.status === 'completed');

  const filteredItems = items.filter(c => {
    if (filter === 'unconfirmed') return !c.is_confirmed;
    if (filter === 'overdue') return isOverdue(c.due_date) && c.status !== 'completed';
    if (filter === 'completed') return c.status === 'completed';
    return true;
  });

  useEffect(() => {
    if (filteredItems.length > 0 && (!focusedId || !filteredItems.some(f => f.id === focusedId))) {
      setFocusedId(filteredItems[0].id);
    }
  }, [filteredItems, focusedId]);

  const handleConfirm = async (id: string) => {
    try {
      await remindersApi.confirm(id);
      setItems(prev => prev.map(c => (c.id === id ? { ...c, is_confirmed: true, status: 'in_progress' } : c)));
      toast('Reminder confirmed into active backlog', 'success', '✓');
    } catch (e: any) {
      toast(e.message ?? 'Failed to confirm reminder', 'error', '✗');
    }
  };

  const handleMarkCompleted = async (id: string) => {
    try {
      await remindersApi.update(id, { status: 'completed' } as any);
      setItems(prev => prev.map(c => (c.id === id ? { ...c, status: 'completed' } : c)));
      toast('Reminder marked completed', 'success', '✓');
    } catch (e: any) {
      toast(e.message ?? 'Failed to update', 'error', '✗');
    }
  };

  const handleDismiss = async (id: string) => {
    const snapshot = items.find(c => c.id === id);
    setItems(prev => prev.filter(c => c.id !== id));
    try {
      await remindersApi.update(id, { status: 'cancelled' } as any);
    } catch {}
    toast('Reminder dismissed', 'info', '—', snapshot ? {
      actionLabel: 'Undo',
      onAction: () => {
        setItems(prev => [snapshot, ...prev]);
        void remindersApi.update(id, { status: 'pending' } as any);
      },
    } : undefined);
  };

  const handleSaveInlineEdit = async (id: string) => {
    const nextDesc = editingText.trim();
    setEditingId(null);
    if (!nextDesc) return;
    setItems(prev => prev.map(c => (c.id === id ? { ...c, description: nextDesc } : c)));
    try {
      await remindersApi.update(id, { description: nextDesc } as any);
      toast('Updated commitment text', 'success', '✓');
    } catch {
      toast('Saved locally', 'info', 'ℹ');
    }
  };

  useEffect(() => {
    if (filter !== 'unconfirmed') return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || editingId) return;
      if (!focusedId) return;
      const target = filteredItems.find(x => x.id === focusedId);
      if (!target) return;

      const k = e.key.toLowerCase();
      if (k === 'c') {
        e.preventDefault();
        void handleConfirm(target.id);
      } else if (k === 'e') {
        e.preventDefault();
        setEditingId(target.id);
        setEditingText(target.description);
      } else if (k === 'x') {
        e.preventDefault();
        void handleDismiss(target.id);
      } else if (k === 'arrowdown') {
        e.preventDefault();
        const idx = filteredItems.findIndex(x => x.id === focusedId);
        if (idx >= 0 && idx + 1 < filteredItems.length) setFocusedId(filteredItems[idx + 1].id);
      } else if (k === 'arrowup') {
        e.preventDefault();
        const idx = filteredItems.findIndex(x => x.id === focusedId);
        if (idx > 0) setFocusedId(filteredItems[idx - 1].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, focusedId, editingId, filteredItems]);

  return (
    <div className="page-body">
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <ExecDuo pose={unconfirmedItems.length > 0 ? 'reminders' : 'success'} size={112} />
            <div>
              <h1 className="page-title">Reminders Ledger</h1>
              <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>
                Confirm AI-extracted commitments and track obligations across calls.
              </div>
            </div>
          </div>

          <div className="page-header-actions">
            <Button variant="secondary" size="sm" onClick={loadData} loading={loading}>
              ↺ Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'briefing' })}>
              Sync Inter-Meeting Tasks →
            </Button>
          </div>
        </div>
      </Card>

      {/* 4 KPI Tiles */}
      <div className="stats-grid">
        <div className="stat-card" onClick={() => setFilter('unconfirmed')}>
          <div className="stat-label">Needs Review</div>
          <div className="stat-value" style={{ color: unconfirmedItems.length > 0 ? 'var(--warning)' : 'var(--text-primary)' }}>
            {unconfirmedItems.length}
          </div>
          <div className="stat-sub">AI-proposed commitments</div>
        </div>
        <div className="stat-card" onClick={() => setFilter('overdue')}>
          <div className="stat-label">Overdue</div>
          <div className="stat-value" style={{ color: overdueItems.length > 0 ? 'var(--danger)' : 'var(--success)' }}>
            {overdueItems.length}
          </div>
          <div className="stat-sub">Past stated due date</div>
        </div>
        <div className="stat-card" onClick={() => setFilter('all')}>
          <div className="stat-label">All Active</div>
          <div className="stat-value" style={{ color: 'var(--accent)' }}>
            {items.filter(c => c.status !== 'completed').length}
          </div>
          <div className="stat-sub">Across meetings &amp; projects</div>
        </div>
        <div className="stat-card" onClick={() => setFilter('completed')}>
          <div className="stat-label">Completed</div>
          <div className="stat-value" style={{ color: 'var(--success)' }}>{completedItems.length}</div>
          <div className="stat-sub">Verified done</div>
        </div>
      </div>

      {/* Filter Chips & Keyboard Triage Hints */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="tablist">
          {[
            { key: 'unconfirmed' as const, label: `Needs Review (${unconfirmedItems.length})` },
            { key: 'overdue' as const, label: `Overdue (${overdueItems.length})` },
            { key: 'all' as const, label: `All Active (${items.length})` },
            { key: 'completed' as const, label: `Completed (${completedItems.length})` },
          ].map(t => (
            <Chip key={t.key} active={filter === t.key} onClick={() => setFilter(t.key)}>
              {t.label}
            </Chip>
          ))}
        </div>

        {filter === 'unconfirmed' && filteredItems.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
            <span>Keys:</span>
            <kbd className="kbd-chip">C</kbd><span>Confirm</span>
            <kbd className="kbd-chip">E</kbd><span>Edit</span>
            <kbd className="kbd-chip">X</kbd><span>Dismiss</span>
          </div>
        )}
      </div>

      {/* Flat List Rows inside Clay Card */}
      {loading ? (
        <Skeleton rows={3} />
      ) : (
        <Card>
          {filteredItems.length === 0 ? (
            <EmptyState
              pose="success"
              title="All caught up!"
              description="No reminders pending action in this view."
            />
          ) : (
            <div className="rows-stack">
              {filteredItems.map(c => {
                const overdue = isOverdue(c.due_date) && c.status !== 'completed';
                const isDone = c.status === 'completed';
                const isFocused = focusedId === c.id && filter === 'unconfirmed';
                return (
                  <Row
                    key={c.id}
                    selected={isFocused}
                    onClick={() => setFocusedId(c.id)}
                    style={{ justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', position: 'relative' }}
                  >
                    <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {editingId === c.id ? (
                        <Input
                          autoFocus
                          value={editingText}
                          onChange={e => setEditingText(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSaveInlineEdit(c.id);
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                            }
                          }}
                          onBlur={() => void handleSaveInlineEdit(c.id)}
                        />
                      ) : (
                        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                          <EntityText text={c.description} />
                        </div>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className={`badge ${overdue ? 'badge-danger' : isDone ? 'badge-ready' : c.is_confirmed ? 'badge-indigo' : 'badge-warning'}`}>
                          {overdue ? '⚠ Overdue' : isDone ? '✓ Confirmed' : c.is_confirmed ? '✓ Confirmed' : '⏳ Needs review'}
                        </span>
                        <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                          <EntityText text={c.owner_name || c.responsible_person || 'You'} />
                          {c.due_date ? ` · Due ${fmt(c.due_date)}` : ''}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={e => {
                            e.stopPropagation();
                            setSourcePopoverId(prev => (prev === c.id ? null : c.id));
                          }}
                          style={{ minHeight: 34, padding: '2px 10px', fontSize: 12 }}
                        >
                          📄 Source
                        </Button>
                      </div>

                      {sourcePopoverId === c.id && (
                        <div className="clay-well" onClick={e => e.stopPropagation()} style={{ fontSize: 13.5 }}>
                          “{c.source_excerpt || 'Extracted from meeting notes and briefing context.'}”
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }} onClick={e => e.stopPropagation()}>
                      <Button
                        variant="ghost"
                        size="sm"
                        title="Edit commitment (E)"
                        onClick={() => {
                          setEditingId(c.id);
                          setEditingText(c.description);
                        }}
                      >
                        <EditIcon size={14} />
                      </Button>
                      {!c.is_confirmed ? (
                        <>
                          <Button variant="secondary" size="sm" onClick={() => void handleConfirm(c.id)}>✓ Confirm</Button>
                          <Button variant="ghost" size="sm" onClick={() => void handleDismiss(c.id)}>✕</Button>
                        </>
                      ) : !isDone ? (
                        <>
                          <Button variant="secondary" size="sm" onClick={() => void handleMarkCompleted(c.id)}>✓ Mark Done</Button>
                          <Button variant="ghost" size="sm" onClick={() => void handleDismiss(c.id)}>Cancel</Button>
                        </>
                      ) : null}
                    </div>
                  </Row>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
