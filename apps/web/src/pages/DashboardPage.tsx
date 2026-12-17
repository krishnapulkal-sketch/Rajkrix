import { useEffect, useState, useCallback } from 'react';
import {
  briefingsApi,
  meetingsApi,
  commitmentsApi,
  integrationsApi,
} from '../api';
import type { Meeting, Commitment, IntegrationHealth } from '../api';
import { useApp, useToast } from '../store';
import { ExecDuo } from '../components/ExecDuo';
import { EntityText } from '../components/EntityText';
import { SparkleBurst } from '../components/SparkleBurst';
import { Button, Card, Chip, Drawer, EmptyState, Row } from '../components/clay';
import { AlertTriangleIcon, MailIcon, RadioIcon } from '../components/Icons';

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return iso;
  }
}

function timeUntil(iso: string) {
  try {
    const diff = new Date(iso).getTime() - Date.now();
    if (diff < 0) return 'In Progress';
    const h = Math.floor(diff / 3_600_000);
    const m = Math.floor((diff % 3_600_000) / 60_000);
    return h > 0 ? `in ${h}h ${m}m` : `in ${m}m`;
  } catch {
    return '—';
  }
}

function useCountUp(target: number, durationMs = 350): number {
  const [val, setVal] = useState(0);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(Math.round(target * eased));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);
  return val;
}

type KpiPreviewType = null | 'meetings' | 'briefings' | 'reminders' | 'integrations';
type HealthPopoverType = null | 'google' | 'openclaw' | 'safety';

export default function DashboardPage() {
  const { state, dispatch } = useApp();
  const toast = useToast();

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [allCommitments, setAllCommitments] = useState<Commitment[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationHealth[]>([]);
  const [googleStatus, setGoogleStatus] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [lightningBrief, setLightningBrief] = useState<{ meetingTitle: string; bullets: string[]; risk: string } | null>(null);

  const [kpiDrawer, setKpiDrawer] = useState<KpiPreviewType>(null);
  const [healthPopover, setHealthPopover] = useState<HealthPopoverType>(null);
  const [testingOpenClaw, setTestingOpenClaw] = useState(false);
  const [burstKey, setBurstKey] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, c, allC, ih, gs] = await Promise.allSettled([
        meetingsApi.list(10, 'upcoming'),
        commitmentsApi.list({ is_confirmed: 'false', status: 'pending' } as any),
        commitmentsApi.list(),
        integrationsApi.health(),
        integrationsApi.googleStatus(),
      ]);
      if (m.status === 'fulfilled') setMeetings(m.value ?? []);
      if (c.status === 'fulfilled') setCommitments(c.value ?? []);
      if (allC.status === 'fulfilled') setAllCommitments(allC.value ?? []);
      if (ih.status === 'fulfilled') setIntegrations(ih.value?.integrations ?? []);
      if (gs.status === 'fulfilled') setGoogleStatus(gs.value);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSync = async () => {
    setSyncing(true);
    dispatch({ type: 'SET_SYNCING', value: true, label: 'Syncing Google Calendar…' });
    try {
      await integrationsApi.calendarSync(true);
      toast('Calendar synchronized', 'success', '✓');
      await load();
    } catch (e: any) {
      toast(e.message ?? 'Sync failed', 'error', '✗');
    } finally {
      setSyncing(false);
      dispatch({ type: 'SET_SYNCING', value: false });
    }
  };

  const handleConfirm = async (id: string) => {
    const item = commitments.find(x => x.id === id);
    try {
      await commitmentsApi.confirm(id);
      setCommitments(c => c.filter(x => x.id !== id));
      setBurstKey(k => k + 1);
      toast('Reminder confirmed into active ledger', 'success', '✓');
    } catch (e: any) {
      toast(e.message ?? 'Failed to confirm reminder', 'error', '✗');
      if (item) setCommitments(prev => (prev.some(x => x.id === id) ? prev : [item, ...prev]));
    }
  };

  const handleDismiss = async (id: string) => {
    const removed = commitments.find(x => x.id === id);
    setCommitments(c => c.filter(x => x.id !== id));
    try {
      await commitmentsApi.update(id, { status: 'cancelled' });
      toast('Reminder dismissed', 'info', '—', removed ? {
        actionLabel: 'Undo',
        onAction: () => {
          setCommitments(prev => [removed, ...prev]);
          void commitmentsApi.update(id, { status: 'pending' });
        },
      } : undefined);
    } catch (e: any) {
      toast(e.message ?? 'Failed to dismiss reminder', 'error', '✗');
      if (removed) setCommitments(prev => [removed, ...prev]);
    }
  };

  const handleTestOpenClaw = async () => {
    setTestingOpenClaw(true);
    dispatch({ type: 'SET_SYNCING', value: true, label: 'Testing OpenClaw…' });
    try {
      const res = await integrationsApi.runOpenClawDiagnostics();
      toast(
        res.available ? 'OpenClaw gateway connected (Live)' : 'OpenClaw running in safe mock mode',
        res.available ? 'success' : 'info',
        res.available ? '✓' : '🛡'
      );
      setHealthPopover(null);
    } catch (e: any) {
      toast(e?.message || 'Diagnostics check failed', 'error', '✕');
    } finally {
      setTestingOpenClaw(false);
      dispatch({ type: 'SET_SYNCING', value: false });
    }
  };

  const handleSendMorningDigest = async () => {
    setSendingDigest(true);
    try {
      const overrideEmail = localStorage.getItem('mpa_digest_recipient')?.trim() || undefined;
      const res = await briefingsApi.sendDigest(overrideEmail ? { recipient_email: overrideEmail } : {});
      toast(`Morning Briefing sent via ${res.provider} to ${res.recipient}`, 'success', '✓');
    } catch (e: any) {
      toast(e?.message || 'Could not send Morning Digest email', 'error', '✕');
    } finally {
      setSendingDigest(false);
    }
  };

  const nextMeeting = meetings[0];
  const overdueCount = commitments.filter(
    c => c.due_date && new Date(c.due_date).getTime() < Date.now()
  ).length;
  const healthyIntegrationsCount = integrations.filter(i => i.health_status === 'healthy').length;

  const backToBackAlert = (() => {
    const sorted = [...meetings].sort(
      (a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime()
    );
    for (let i = 0; i < sorted.length - 1; i++) {
      const gapMins = Math.round(
        (new Date(sorted[i + 1].start_time).getTime() - new Date(sorted[i].end_time).getTime()) / 60000
      );
      if (gapMins >= 0 && gapMins < 10) {
        return { first: sorted[i], second: sorted[i + 1], gapMins };
      }
    }
    return null;
  })();

  const leverageSummary = (() => {
    const active = allCommitments.filter(c => c.status === 'pending' || c.status === 'in_progress');
    const myName = (state.user?.full_name || '').toLowerCase();
    const youOwe = active.filter(c => {
      const o = (c.owner_name || '').toLowerCase();
      return !o || o === 'me' || o.includes('executive') || (myName && o.includes(myName));
    });
    const theyOwe = active.filter(c => !youOwe.includes(c));
    return { youOweCount: youOwe.length, theyOweCount: theyOwe.length };
  })();

  const handleLightningBrief = (target: Meeting) => {
    if (lightningBrief?.meetingTitle === target.title) {
      setLightningBrief(null);
      return;
    }
    const openOwners = allCommitments
      .filter(c => c.status === 'pending' || c.status === 'in_progress')
      .slice(0, 2)
      .map(c => `${c.owner_name}: ${c.description}`);
    setLightningBrief({
      meetingTitle: target.title,
      bullets: [
        `Objective: ${target.purpose || 'Align on core milestones & executive sign-off.'}`,
        openOwners[0] ? `Open Leverage: ${openOwners[0]}` : 'Confirm SLA owners and explicit next-step deadlines.',
        'Lock action summary before call closes so follow-up can be approved in 1 click.',
      ],
      risk: `Transition Overload: <10m buffer before ${target.title}. Stay focused on the top 2 blockers.`,
    });
  };

  const animMeetings = useCountUp(meetings.length);
  const animBriefings = useCountUp(meetings.length);
  const animReminders = useCountUp(commitments.length);

  return (
    <div className="page-body">
      {/* Header Row */}
      <div className="page-header-row">
        <div>
          <h1 className="page-title">Daily Command Center</h1>
          <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 8 }}>
            {new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
          </div>
        </div>

        <div className="page-header-actions">
          <Button variant="secondary" size="sm" onClick={() => void handleSendMorningDigest()} loading={sendingDigest}>
            <MailIcon size={15} /> Email Digest
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void load()} loading={loading}>
            ↺ Refresh
          </Button>
          <Button variant="primary" size="sm" onClick={() => void handleSync()} loading={syncing}>
            ⟳ Sync Calendar
          </Button>
        </div>
      </div>

      {/* Back-to-Back Overload Alert (renders cleanly when detected) */}
      {backToBackAlert && (
        <Card style={{ background: 'var(--warning-soft)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span style={{ color: 'var(--warning)' }}><AlertTriangleIcon size={18} /></span>
              <div>
                <div className="card-title">Back-to-Back Overload ({backToBackAlert.gapMins}m buffer)</div>
                <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                  <strong>{backToBackAlert.first.title}</strong> runs right into <strong>{backToBackAlert.second.title}</strong>.
                </div>
              </div>
            </div>
            <Button variant="secondary" size="sm" onClick={() => handleLightningBrief(backToBackAlert.second)}>
              ⚡ {lightningBrief?.meetingTitle === backToBackAlert.second.title ? 'Hide Brief' : '30-Sec Lightning Brief'}
            </Button>
          </div>

          {lightningBrief?.meetingTitle === backToBackAlert.second.title && (
            <div className="clay-well">
              <div className="field-label">30-Second Transition Brief — {lightningBrief.meetingTitle}</div>
              <ul style={{ margin: '0 0 8px 20px', padding: 0, fontSize: 14 }}>
                {lightningBrief.bullets.map((b, i) => <li key={i}>{b}</li>)}
              </ul>
              <div style={{ fontSize: 13.5, color: 'var(--danger)', fontWeight: 700 }}>
                ⚠ {lightningBrief.risk}
              </div>
            </div>
          )}
        </Card>
      )}

      {/* ── Bento Grid (4 cols desktop, 2 tablet, 1 mobile, 24px gap) ── */}
      <div className="bento-grid">
        {/* Hero Card: Next Meeting (2x2 on desktop) */}
        <Card className="bento-hero" style={{ justifyContent: 'space-between' }}>
          {nextMeeting ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
                <span className="badge badge-indigo">✦ Next Up · {timeUntil(nextMeeting.start_time)}</span>
                <span className="badge badge-ready">✓ Briefing Ready</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, flexWrap: 'wrap' }}>
                <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ fontSize: 22, fontWeight: 800, lineHeight: 1.3, color: 'var(--text-primary)' }}>
                    {nextMeeting.title}
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                    {formatDate(nextMeeting.start_time)} · {formatTime(nextMeeting.start_time)}
                  </div>
                  <div className="clay-well" style={{ fontSize: 14, color: 'var(--text-primary)' }}>
                    {nextMeeting.purpose || 'Executive briefing and commitment alignment'}
                  </div>
                </div>
                <ExecDuo pose="dashboard" size={140} />
              </div>

              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                <Button
                  variant="primary"
                  onClick={() => dispatch({ type: 'SET_PAGE', page: 'briefing', meetingId: nextMeeting.id })}
                >
                  ✦ Open 60-Sec Briefing
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => dispatch({ type: 'SET_PAGE', page: 'live', meetingId: nextMeeting.id })}
                >
                  <RadioIcon size={15} /> Live Co-Pilot
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => dispatch({ type: 'SET_PAGE', page: 'chat', meetingId: nextMeeting.id })}
                >
                  💬 Spar
                </Button>
                {nextMeeting.join_url && (
                  <a
                    href={nextMeeting.join_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost"
                  >
                    🔗 Join Call
                  </a>
                )}
              </div>
            </>
          ) : (
            <EmptyState
              pose="dashboard"
              title="Your day is wide open"
              description="Sync Google Calendar or add a meeting to start preparing briefings."
              action={
                <Button variant="primary" onClick={() => dispatch({ type: 'SET_PAGE', page: 'meetings' })}>
                  + Add Meeting
                </Button>
              }
            />
          )}
        </Card>

        {/* 4 Single-Tile KPI Widgets */}
        <div className="stat-card bento-span-1" onClick={() => setKpiDrawer('meetings')}>
          <div className="stat-label">Upcoming Meetings</div>
          <div className="stat-value">{animMeetings}</div>
          <div className="stat-sub">Preview schedule →</div>
        </div>

        <div className="stat-card bento-span-1" onClick={() => setKpiDrawer('briefings')}>
          <div className="stat-label">Prepared Briefings</div>
          <div className="stat-value" style={{ color: 'var(--accent)' }}>{animBriefings}</div>
          <div className="stat-sub">Inspect dossiers →</div>
        </div>

        <div className="stat-card bento-span-1" onClick={() => setKpiDrawer('reminders')}>
          <div className="stat-label">Needs Review</div>
          <div className="stat-value" style={{ color: overdueCount > 0 ? 'var(--danger)' : 'var(--warning)' }}>
            {animReminders}
          </div>
          <div className="stat-sub">
            {overdueCount > 0 ? `${overdueCount} overdue · Review` : 'AI commitments pending'}
          </div>
        </div>

        <div className="stat-card bento-span-1" onClick={() => dispatch({ type: 'SET_PAGE', page: 'contacts' })}>
          <div className="stat-label">Negotiation Leverage</div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
            <span className="stat-value" style={{ color: 'var(--success)' }}>{leverageSummary.theyOweCount}</span>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>owed to you</span>
            <span className="stat-value" style={{ color: 'var(--warning)' }}>{leverageSummary.youOweCount}</span>
            <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>you owe</span>
          </div>
          <div className="stat-sub">{healthyIntegrationsCount}/3 integrations healthy →</div>
        </div>
      </div>

      {/* ── Below-the-Fold 2-Column Flat Lists (Max 5 rows per card) ── */}
      <h2 className="section-heading">Focus Queue &amp; Schedule</h2>
      <div className="two-col">
        {/* Left: Reminders Awaiting Triage */}
        <Card style={{ position: 'relative' }}>
          <SparkleBurst triggerKey={burstKey} />
          <div className="card-header">
            <div>
              <div className="card-title">Needs Review</div>
              <div className="card-sub" style={{ marginBottom: 0 }}>Confirm or dismiss AI-extracted commitments</div>
            </div>
            <Button variant="ghost" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'commitments' })}>
              View all ({commitments.length}) →
            </Button>
          </div>

          {commitments.length === 0 ? (
            <EmptyState
              pose="success"
              title="All caught up!"
              description="Zero reminders awaiting confirmation."
            />
          ) : (
            <div className="rows-stack">
              {commitments.slice(0, 5).map(c => {
                const isOverdue = c.due_date && new Date(c.due_date).getTime() < Date.now();
                return (
                  <Row key={c.id} style={{ justifyContent: 'space-between', flexWrap: 'wrap', cursor: 'default' }}>
                    <div style={{ flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                        <EntityText text={c.description} />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className={`badge ${isOverdue ? 'badge-overdue' : 'badge-inferred'}`}>
                          {isOverdue ? '⚠ Overdue' : '⏳ Needs review'}
                        </span>
                        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                          {c.owner_name || c.responsible_person || 'You'}
                          {c.due_date ? ` · Due ${formatDate(c.due_date)}` : ''}
                        </span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Button variant="secondary" size="sm" onClick={() => void handleConfirm(c.id)}>
                        ✓ Confirm
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => void handleDismiss(c.id)}>
                        ✕
                      </Button>
                    </div>
                  </Row>
                );
              })}
            </div>
          )}
        </Card>

        {/* Right: Upcoming Schedule */}
        <Card>
          <div className="card-header">
            <div>
              <div className="card-title">Today's Schedule</div>
              <div className="card-sub" style={{ marginBottom: 0 }}>Click any call to open its 60-second briefing</div>
            </div>
            <Button variant="ghost" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'meetings' })}>
              View all ({meetings.length}) →
            </Button>
          </div>

          {meetings.length === 0 ? (
            <EmptyState
              pose="dashboard"
              title="No meetings scheduled"
              description="Sync Google Calendar or add an upcoming meeting."
              action={
                <Button variant="primary" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'meetings' })}>
                  + Schedule Meeting
                </Button>
              }
            />
          ) : (
            <div className="rows-stack">
              {meetings.slice(0, 5).map((m, idx) => (
                <Row
                  key={m.id}
                  onClick={() => dispatch({ type: 'SET_PAGE', page: 'briefing', meetingId: m.id })}
                  style={{ justifyContent: 'space-between' }}
                >
                  <div style={{ minWidth: 72 }}>
                    <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--accent)' }}>{formatTime(m.start_time)}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{formatDate(m.start_time)}</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {m.title}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                      {idx === 0 ? 'Next in line' : 'Upcoming'} {m.join_url ? '· Video link' : ''}
                    </div>
                  </div>
                  <span className="badge badge-ready">✓ Prep →</span>
                </Row>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* ── Calm System Health Strip ── */}
      <Card style={{ overflow: 'visible' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <Chip onClick={() => setHealthPopover(p => (p === 'google' ? null : 'google'))}>
                <span>{googleStatus?.connected ? '🟢' : '🟡'}</span>
                Google Calendar: {googleStatus?.connected ? 'Connected' : 'Check OAuth'}
              </Chip>
              {healthPopover === 'google' && (
                <div className="cmdk-modal" style={{ position: 'absolute', bottom: 'calc(100% + 12px)', left: 0, width: 300, padding: 20, zIndex: 50 }}>
                  <div className="card-title">Google Calendar Sync</div>
                  <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: '8px 0 16px' }}>
                    {googleStatus?.connected
                      ? `Connected (${googleStatus?.email ?? 'Authorized'})`
                      : 'Connect Google Calendar inside Integrations for automatic event pulls.'}
                  </p>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button variant="primary" size="sm" onClick={() => { setHealthPopover(null); void handleSync(); }}>Sync Now</Button>
                    <Button variant="ghost" size="sm" onClick={() => setHealthPopover(null)}>Close</Button>
                  </div>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              <Chip onClick={() => setHealthPopover(p => (p === 'openclaw' ? null : 'openclaw'))}>
                <span>🟢</span> OpenClaw Bot: Consent Enforced
              </Chip>
              {healthPopover === 'openclaw' && (
                <div className="cmdk-modal" style={{ position: 'absolute', bottom: 'calc(100% + 12px)', left: 0, width: 300, padding: 20, zIndex: 50 }}>
                  <div className="card-title">OpenClaw Diagnostics</div>
                  <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: '8px 0 16px' }}>
                    Two-party consent gate active before live call entry and transcript capture.
                  </p>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button variant="primary" size="sm" loading={testingOpenClaw} onClick={() => void handleTestOpenClaw()}>Test Now</Button>
                    <Button variant="ghost" size="sm" onClick={() => setHealthPopover(null)}>Close</Button>
                  </div>
                </div>
              )}
            </div>

            <div style={{ position: 'relative' }}>
              <Chip onClick={() => setHealthPopover(p => (p === 'safety' ? null : 'safety'))}>
                <span>🛡️</span> Epistemic Safety: Draft-Only
              </Chip>
              {healthPopover === 'safety' && (
                <div className="cmdk-modal" style={{ position: 'absolute', bottom: 'calc(100% + 12px)', left: 0, width: 300, padding: 20, zIndex: 50 }}>
                  <div className="card-title">Safety Invariants</div>
                  <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: '8px 0 16px' }}>
                    Zero auto-sent emails. Model inferences remain distinct from verified citations.
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => { setHealthPopover(null); dispatch({ type: 'SET_PAGE', page: 'settings' }); }}>
                    Security Settings →
                  </Button>
                </div>
              )}
            </div>
          </div>

          <Button variant="ghost" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'integrations' })}>
            Manage Integrations →
          </Button>
        </div>
      </Card>

      {/* KPI Preview Slide-Over Drawer */}
      <Drawer
        open={!!kpiDrawer}
        onClose={() => setKpiDrawer(null)}
        title={
          kpiDrawer === 'meetings'
            ? `Upcoming Meetings (${meetings.length})`
            : kpiDrawer === 'briefings'
              ? `Prepared Briefings (${meetings.length})`
              : kpiDrawer === 'reminders'
                ? `Needs Review (${commitments.length})`
                : `Integration Health (${integrations.length})`
        }
        subtitle="Click any item to drill down"
        footer={
          <Button
            variant="primary"
            onClick={() => {
              const target =
                kpiDrawer === 'reminders'
                  ? 'commitments'
                  : kpiDrawer === 'integrations'
                    ? 'integrations'
                    : kpiDrawer === 'briefings'
                      ? 'briefing'
                      : 'meetings';
              setKpiDrawer(null);
              dispatch({ type: 'SET_PAGE', page: target });
            }}
          >
            Open Full View →
          </Button>
        }
      >
        {(kpiDrawer === 'meetings' || kpiDrawer === 'briefings') &&
          (meetings.length === 0 ? (
            <EmptyState pose="dashboard" title="No upcoming meetings" description="Sync Google Calendar to load events." />
          ) : (
            <div className="rows-stack">
              {meetings.map(m => (
                <Row
                  key={m.id}
                  onClick={() => {
                    setKpiDrawer(null);
                    dispatch({ type: 'SET_PAGE', page: 'briefing', meetingId: m.id });
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>{m.title}</div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                      {formatDate(m.start_time)} · {formatTime(m.start_time)}
                    </div>
                  </div>
                  <span className="badge badge-indigo">Open →</span>
                </Row>
              ))}
            </div>
          ))}

        {kpiDrawer === 'reminders' &&
          (commitments.length === 0 ? (
            <EmptyState pose="success" title="All commitments confirmed" description="Zero items pending review." />
          ) : (
            <div className="rows-stack">
              {commitments.map(c => (
                <Row key={c.id} style={{ justifyContent: 'space-between', flexWrap: 'wrap', cursor: 'default' }}>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <EntityText text={c.description} />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button variant="secondary" size="sm" onClick={() => void handleConfirm(c.id)}>✓ Confirm</Button>
                    <Button variant="ghost" size="sm" onClick={() => void handleDismiss(c.id)}>Dismiss</Button>
                  </div>
                </Row>
              ))}
            </div>
          ))}

        {kpiDrawer === 'integrations' && (
          <div className="rows-stack">
            {integrations.map(ig => (
              <Row key={ig.integration_type} style={{ justifyContent: 'space-between', cursor: 'default' }}>
                <div>
                  <div style={{ fontWeight: 700, textTransform: 'capitalize' }}>
                    {ig.integration_type.replace('_', ' ')}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Mode: {ig.attendance_mode}</div>
                </div>
                <span className={`badge ${ig.health_status === 'healthy' ? 'badge-ready' : 'badge-warning'}`}>
                  {ig.health_status}
                </span>
              </Row>
            ))}
          </div>
        )}
      </Drawer>
    </div>
  );
}
