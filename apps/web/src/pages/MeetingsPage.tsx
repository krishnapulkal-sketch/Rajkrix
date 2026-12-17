import { useEffect, useState } from 'react';
import { meetingsApi } from '../api';
import type { Meeting } from '../api';
import { useApp, useToast } from '../store';
import { Button, Card, Chip, EmptyState, Input, Row, Select, Skeleton } from '../components/clay';

function formatDT(iso: string) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function priorityBadge(imp: string | number) {
  const str = String(imp).toLowerCase();
  if (str === 'critical' || str === 'high' || Number(imp) >= 4) {
    return { cls: 'badge-danger', label: '⚠ High Stakes' };
  }
  if (str === 'medium' || Number(imp) >= 2) {
    return { cls: 'badge-warning', label: 'Medium' };
  }
  return { cls: 'badge-ready', label: 'Low' };
}

function defaultLocalRange() {
  const start = new Date(Date.now() + 3_600_000);
  const end = new Date(start.getTime() + 3_600_000);
  const toLocalInput = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  return { start_time: toLocalInput(start), end_time: toLocalInput(end) };
}

export default function MeetingsPage() {
  const { dispatch } = useApp();
  const toast = useToast();
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'completed'>('upcoming');
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(() => ({
    title: '',
    purpose: '',
    ...defaultLocalRange(),
    user_importance_override: 'medium',
    join_url: '',
  }));

  useEffect(() => {
    setLoading(true);
    meetingsApi
      .list(50, filter === 'all' ? undefined : filter)
      .then(m => setMeetings(m ?? []))
      .catch(() => setMeetings([]))
      .finally(() => setLoading(false));
  }, [filter]);

  const handleCreate = async () => {
    if (!form.title.trim() || !form.start_time || !form.end_time) {
      toast('Title, start time, and end time are required', 'error', '!');
      return;
    }
    const startDate = new Date(form.start_time);
    const endDate = new Date(form.end_time);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) {
      toast('End time must be after start time', 'error', '!');
      return;
    }
    try {
      const m = await meetingsApi.create({
        title: form.title.trim(),
        purpose: form.purpose.trim() || undefined,
        start_time: startDate.toISOString(),
        end_time: endDate.toISOString(),
        user_importance_override: form.user_importance_override,
        join_url: form.join_url.trim() || undefined,
      });
      setMeetings(prev => [m, ...prev]);
      setShowCreate(false);
      setForm({ title: '', purpose: '', ...defaultLocalRange(), user_importance_override: 'medium', join_url: '' });
      toast('Meeting created', 'success', '✓');
    } catch (e: any) {
      toast(e.message, 'error', '✗');
    }
  };

  return (
    <div className="page-body">
      <div className="page-header-row">
        <div>
          <h1 className="page-title">Meetings</h1>
          <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 6 }}>
            {meetings.length} {filter} calls
          </div>
        </div>
        <Button variant="primary" onClick={() => setShowCreate(v => !v)}>
          ＋ New Meeting
        </Button>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['upcoming', 'all', 'completed'] as const).map(f => (
          <Chip key={f} active={filter === f} onClick={() => setFilter(f)}>
            {f.charAt(0).toUpperCase() + f.slice(1)}
          </Chip>
        ))}
      </div>

      {showCreate && (
        <Card>
          <div className="card-title">Schedule New Meeting</div>
          <div className="two-col">
            <Input
              label="Title *"
              placeholder="Meeting title"
              value={form.title}
              onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
            />
            <Input
              label="Purpose"
              placeholder="Goal of the meeting"
              value={form.purpose}
              onChange={e => setForm(f => ({ ...f, purpose: e.target.value }))}
            />
            <Input
              label="Start Time"
              type="datetime-local"
              value={form.start_time}
              onChange={e => setForm(f => ({ ...f, start_time: e.target.value }))}
            />
            <Input
              label="End Time"
              type="datetime-local"
              value={form.end_time}
              onChange={e => setForm(f => ({ ...f, end_time: e.target.value }))}
            />
            <Select
              label="Importance"
              value={form.user_importance_override}
              onChange={e => setForm(f => ({ ...f, user_importance_override: e.target.value }))}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </Select>
            <Input
              label="Video Join URL (optional)"
              placeholder="https://meet.google.com/..."
              value={form.join_url}
              onChange={e => setForm(f => ({ ...f, join_url: e.target.value }))}
            />
          </div>
          <div style={{ display: 'flex', gap: 12 }}>
            <Button variant="primary" onClick={handleCreate}>Create Meeting</Button>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
          </div>
        </Card>
      )}

      {loading ? (
        <Skeleton rows={3} />
      ) : (
        <Card>
          {meetings.length === 0 ? (
            <EmptyState
              pose="dashboard"
              title={`No ${filter} meetings`}
              description="Schedule a meeting manually or sync Google Calendar from Integrations."
              action={<Button variant="primary" onClick={() => setShowCreate(true)}>＋ New Meeting</Button>}
            />
          ) : (
            <div className="rows-stack">
              {meetings.map(m => {
                const prio = priorityBadge(m.effective_importance);
                return (
                  <Row
                    key={m.id}
                    onClick={() => dispatch({ type: 'SET_PAGE', page: 'briefing', meetingId: m.id })}
                    style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}
                  >
                    <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 15.5 }}>{m.title}</strong>
                        <span className={`badge ${prio.cls}`}>{prio.label}</span>
                        {m.has_transcript && <span className="badge badge-ready">✓ Transcript</span>}
                      </div>
                      {m.purpose && <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>{m.purpose}</div>}
                      <div style={{ fontSize: 12.5, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
                        {formatDT(m.start_time)}{m.end_time ? ` → ${formatDT(m.end_time)}` : ''}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }} onClick={e => e.stopPropagation()}>
                      <Button variant="secondary" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'live', meetingId: m.id })}>
                        Live Co-Pilot
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'briefing', meetingId: m.id })}>
                        Briefing →
                      </Button>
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
