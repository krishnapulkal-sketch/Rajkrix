import { useEffect, useMemo, useState } from 'react';
import {
  briefingsApi,
  commitmentsApi,
  integrationsApi,
  interMeetingApi,
  meetingsApi,
} from '../api';
import type { Briefing, InterMeetingSyncResult, Meeting, Reminder } from '../api';
import { useApp, useToast } from '../store';
import { ExecDuo } from '../components/ExecDuo';
import DocumentDropzone from '../components/DocumentDropzone';
import FollowUpEmailDrawer from '../components/FollowUpEmailDrawer';
import { Button, Card, Drawer, EmptyState, Row, Select, Skeleton, Textarea } from '../components/clay';
import { CopyIcon, MailIcon, PrinterIcon, RadioIcon } from '../components/Icons';

const SAMPLE_INTER_MEETING_REPORT = `INTER-MEETING TASK PROGRESS REPORT
1. Deliverable Completed: Quarterly Security Audit Report
- Completed the quarterly security audit report ahead of compliance review.

2. API Integration Work:
- Followed up with backend engineering on API integration status; currently in progress.`;

function getGreeting(fullName?: string) {
  const h = new Date().getHours();
  const period = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const first = fullName?.trim().split(/\s+/)[0];
  return first ? `${period}, ${first}` : period;
}

function fmtShort(iso?: string) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return iso;
  }
}

function fmtTime(iso?: string) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

export default function BriefingPage() {
  const { state, dispatch } = useApp();
  const toast = useToast();
  const meetingId = state.selectedMeetingId;

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [transcripts, setTranscripts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [readCards, setReadCards] = useState<Record<string, boolean>>({});
  const [snoozedIds, setSnoozedIds] = useState<Record<string, boolean>>({});
  const [activeDrawer, setActiveDrawer] = useState<null | 'inter_meeting' | 'outcomes' | 'transcripts' | 'evidence'>(null);

  const [taskReportText, setTaskReportText] = useState('');
  const [taskReportFile, setTaskReportFile] = useState<File | null>(null);
  const [syncingReport, setSyncingReport] = useState(false);
  const [syncResult, setSyncResult] = useState<InterMeetingSyncResult | null>(null);

  const [postMeetingNotes, setPostMeetingNotes] = useState('');
  const [analyzingOutcome, setAnalyzingOutcome] = useState(false);
  const [outcomeResult, setOutcomeResult] = useState<any>(null);
  const [followUpDrawerOpen, setFollowUpDrawerOpen] = useState(false);
  const [includeUnverifiedExport, setIncludeUnverifiedExport] = useState(false);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [transcriptText, setTranscriptText] = useState('');
  const [uploadingTranscript, setUploadingTranscript] = useState(false);

  useEffect(() => {
    meetingsApi.list(20, 'upcoming')
      .then(list => {
        const rows = list ?? [];
        setMeetings(rows);
        if (!meetingId && rows.length > 0) {
          dispatch({ type: 'SELECT_MEETING', id: rows[0].id });
        } else if (rows.length === 0) {
          setLoading(false);
        }
      })
      .catch(() => {
        setMeetings([]);
        setLoading(false);
      });
  }, [dispatch, meetingId]);

  useEffect(() => {
    if (!meetingId) return;
    setLoading(true);
    Promise.allSettled([
      meetingsApi.get(meetingId),
      briefingsApi.latest(meetingId),
      integrationsApi.transcripts(meetingId),
      interMeetingApi.getContext(meetingId),
      commitmentsApi.list({ status: 'pending' }),
    ])
      .then(([mRes, bRes, tRes, imRes, cRes]) => {
        setMeeting(mRes.status === 'fulfilled' ? mRes.value : null);
        setBriefing(bRes.status === 'fulfilled' ? bRes.value : null);
        setTranscripts(tRes.status === 'fulfilled' ? (tRes.value as any)?.transcripts ?? [] : []);
        const merged = new Map<string, Reminder>();
        if (imRes.status === 'fulfilled') {
          for (const r of imRes.value?.reminders ?? []) merged.set(r.id, r);
        }
        if (cRes.status === 'fulfilled') {
          for (const r of cRes.value ?? []) {
            if (!r.meeting_id || r.meeting_id === meetingId) merged.set(r.id, r);
          }
        }
        setReminders(Array.from(merged.values()));
      })
      .finally(() => setLoading(false));
  }, [meetingId]);

  const handleGenerate = async () => {
    if (!meeting) return;
    setGenerating(true);
    try {
      const b = await briefingsApi.generate(meeting.id, true);
      setBriefing(b);
      toast('Briefing synthesized', 'success', '✦');
    } catch (e: any) {
      toast(e?.message || 'Briefing generation failed', 'error', '✗');
    } finally {
      setGenerating(false);
    }
  };

  const handleConfirmReminder = async (id: string) => {
    try {
      await commitmentsApi.confirm(id);
      setReminders(prev => prev.map(r => (r.id === id ? { ...r, is_confirmed: true } : r)));
      toast('Commitment confirmed', 'success', '✓');
    } catch (e: any) {
      toast(e?.message || 'Failed to confirm', 'error', '✗');
    }
  };

  const handleSnoozeReminder = async (r: Reminder) => {
    const base = r.due_date ? new Date(r.due_date) : new Date();
    const nextDay = new Date(base.getTime() + 86_400_000).toISOString().slice(0, 10);
    try {
      await commitmentsApi.update(r.id, { due_date: nextDay } as any);
      setReminders(prev => prev.map(x => (x.id === r.id ? { ...x, due_date: nextDay } : x)));
      setSnoozedIds(prev => ({ ...prev, [r.id]: true }));
      toast(`Snoozed to ${fmtShort(nextDay)}`, 'info', '⏰');
    } catch (e: any) {
      toast(e?.message || 'Failed to snooze', 'error', '✗');
    }
  };

  const handleDismissReminder = async (id: string) => {
    try {
      await commitmentsApi.update(id, { status: 'cancelled' } as any);
      setReminders(prev => prev.filter(r => r.id !== id));
      toast('Dismissed', 'info', '—');
    } catch (e: any) {
      toast(e?.message || 'Failed to dismiss', 'error', '✗');
    }
  };

  const handleSyncTaskReport = async () => {
    if (!meeting) return;
    if (!taskReportText.trim() && !taskReportFile) {
      toast('Paste report text or attach a document', 'error', '!');
      return;
    }
    setSyncingReport(true);
    dispatch({ type: 'SET_SYNCING', value: true, label: 'Syncing Inter-Meeting Tasks…' });
    try {
      const res = taskReportFile
        ? await interMeetingApi.uploadReportFile(meeting.id, taskReportFile)
        : await interMeetingApi.uploadReportText(meeting.id, taskReportText.trim());
      setSyncResult(res);
      toast(`Synced: ${res.total_completed} completed, ${res.total_in_progress} in progress`, 'success', '✓');
    } catch (e: any) {
      toast(e?.message || 'Inter-meeting sync failed', 'error', '✗');
    } finally {
      setSyncingReport(false);
      dispatch({ type: 'SET_SYNCING', value: false });
    }
  };

  const handleAnalyzeOutcome = async () => {
    if (!meeting || !postMeetingNotes.trim()) return;
    setAnalyzingOutcome(true);
    try {
      const res = await meetingsApi.analyzeOutcome(meeting.id, postMeetingNotes.trim());
      setOutcomeResult(res);
      toast('Outcomes extracted & draft created', 'success', '✓');
    } catch (e: any) {
      toast(e?.message || 'Outcome analysis failed', 'error', '✗');
    } finally {
      setAnalyzingOutcome(false);
    }
  };

  const handleTranscriptUpload = async () => {
    if (!transcriptText.trim() || !meeting) return;
    setUploadingTranscript(true);
    try {
      await integrationsApi.transcriptUpload({
        meeting_id: meeting.id,
        transcript_text: transcriptText,
        completeness: 'complete',
        consent_verified: true,
      });
      toast('Transcript ingested', 'success', '✓');
      setTranscriptText('');
      const refreshed = await integrationsApi.transcripts(meeting.id);
      setTranscripts(refreshed?.transcripts ?? []);
    } catch (e: any) {
      toast(e?.message || 'Transcript upload failed', 'error', '✗');
    } finally {
      setUploadingTranscript(false);
    }
  };

  const unconfirmedReminders = useMemo(
    () => reminders.filter(r => !r.is_confirmed && !snoozedIds[r.id]),
    [reminders, snoozedIds]
  );
  const confirmedReminders = useMemo(
    () => reminders.filter(r => r.is_confirmed || snoozedIds[r.id]),
    [reminders, snoozedIds]
  );
  const conflicts = briefing?.conflicts_detected ?? [];
  const evidenceItems = briefing?.evidence_items ?? [];
  const directFactsCount = evidenceItems.filter((e: any) => e.source_type === 'direct_fact' || e.verified).length;
  const needsAttentionCount = unconfirmedReminders.length + conflicts.length;

  const handleCopyCleanBrief = async () => {
    if (!meeting) return;
    const lines: string[] = [
      `*EXECUTIVE BRIEF — ${meeting.title}*`,
      `When: ${fmtShort(meeting.start_time)} at ${fmtTime(meeting.start_time)}`,
      '',
    ];
    if (briefing?.executive_summary) {
      lines.push('*Summary*', briefing.executive_summary, '');
    }
    const priorities = briefing?.strategic_priorities ?? [];
    if (priorities.length > 0) {
      lines.push('*Strategic Priorities*');
      priorities.forEach((p: any) => {
        lines.push(`• ${typeof p === 'string' ? p : p.title || p.question || JSON.stringify(p)}`);
      });
      lines.push('');
    }
    const points = briefing?.talking_points ?? [];
    if (points.length > 0) {
      lines.push('*Key Talking Points*');
      points.forEach((tp: any) => {
        lines.push(`• ${typeof tp === 'string' ? tp : tp.point || tp.topic || JSON.stringify(tp)}`);
      });
      lines.push('');
    }
    const cleanEvidence = evidenceItems.filter(
      (ev: any) => includeUnverifiedExport || ev.source_type === 'direct_fact' || ev.verified
    );
    if (cleanEvidence.length > 0) {
      lines.push(includeUnverifiedExport ? '*Evidence (Including Assumptions)*' : '*Verified Facts*');
      cleanEvidence.slice(0, 6).forEach((ev: any) => {
        lines.push(`• [${ev.source_type || 'fact'}] ${ev.claim_text}`);
      });
      lines.push('');
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast('Clean brief copied for Slack / Teams / Notion', 'success', '✓');
    } catch {
      toast('Clipboard unavailable', 'error', '✕');
    }
  };

  const handleSendMorningDigest = async () => {
    setSendingDigest(true);
    try {
      const overrideEmail = localStorage.getItem('mpa_digest_recipient')?.trim() || undefined;
      const res = await briefingsApi.sendDigest({
        recipient_email: overrideEmail,
        meeting_id: meeting?.id,
        include_unverified: includeUnverifiedExport,
      });
      toast(`Morning Briefing sent via ${res.provider} to ${res.recipient}`, 'success', '✓');
    } catch (e: any) {
      toast(e?.message || 'Digest email send failed', 'error', '✕');
    } finally {
      setSendingDigest(false);
    }
  };

  const handlePinInsight = (insightText: string) => {
    try {
      const raw = localStorage.getItem('mpa_pinned_context');
      const existing: string[] = raw ? JSON.parse(raw) : [];
      if (!existing.includes(insightText)) {
        localStorage.setItem('mpa_pinned_context', JSON.stringify([insightText, ...existing].slice(0, 12)));
      }
    } catch { }
  };

  return (
    <div className="page-body">
      {/* Header Strip */}
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <ExecDuo pose="briefing" size={96} />
            <div>
              <h1 className="page-title">{getGreeting(state.user?.full_name)}</h1>
              <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>
                {new Date().toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}
                {meeting ? ` · ${meeting.title} (${fmtShort(meeting.start_time)} at ${fmtTime(meeting.start_time)})` : ''}
              </div>
            </div>
          </div>

          <div className="page-header-actions no-print">
            {meetings.length > 0 && (
              <div style={{ minWidth: 220 }}>
                <Select
                  value={meeting?.id || meetingId || ''}
                  onChange={e => dispatch({ type: 'SELECT_MEETING', id: e.target.value })}
                  aria-label="Select meeting for briefing"
                >
                  {meetings.map(item => (
                    <option key={item.id} value={item.id}>{item.title}</option>
                  ))}
                </Select>
              </div>
            )}
            <Button variant="secondary" size="sm" onClick={handleGenerate} loading={generating} disabled={!meeting}>
              ✦ Re-Synthesize
            </Button>
            {meeting && (
              <Button variant="primary" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'chat', meetingId: meeting.id })}>
                💬 Spar with Agent
              </Button>
            )}
          </div>
        </div>

        {meeting && (
          <div className="no-print" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <Button variant="secondary" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'live', meetingId: meeting.id })}>
                <RadioIcon size={14} /> Live Call Co-Pilot
              </Button>
              <Button variant="secondary" size="sm" onClick={handleCopyCleanBrief}>
                <CopyIcon size={14} /> Copy Clean Brief
              </Button>
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <PrinterIcon size={14} /> Print 1-Page PDF
              </Button>
              <Button variant="secondary" size="sm" loading={sendingDigest} onClick={handleSendMorningDigest}>
                <MailIcon size={14} /> Email Digest
              </Button>
            </div>

            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includeUnverifiedExport}
                onChange={e => setIncludeUnverifiedExport(e.target.checked)}
                style={{ width: 18, height: 18, accentColor: 'var(--accent)' }}
              />
              Include unverified assumptions on export
            </label>
          </div>
        )}
      </Card>

      {/* Contract / Deck Analyzer */}
      <div className="no-print">
        <DocumentDropzone meetingId={meeting?.id} onPinInsight={handlePinInsight} />
      </div>

      {/* 4 High-Signal KPI Tiles */}
      <div className="stats-grid">
        <div className="stat-card" onClick={() => setActiveDrawer('inter_meeting')}>
          <div className="stat-label">Needs Attention</div>
          <div className="stat-value" style={{ color: needsAttentionCount > 0 ? 'var(--warning)' : 'var(--success)' }}>
            {needsAttentionCount}
          </div>
          <div className="stat-sub">{conflicts.length} conflicts · {unconfirmedReminders.length} to confirm</div>
        </div>
        <div className="stat-card" onClick={() => dispatch({ type: 'SET_PAGE', page: 'meetings' })}>
          <div className="stat-label">Upcoming Events</div>
          <div className="stat-value">{meetings.length}</div>
          <div className="stat-sub">{meeting ? `Next at ${fmtTime(meeting.start_time)}` : 'None scheduled'}</div>
        </div>
        <div className="stat-card" onClick={() => setActiveDrawer('evidence')}>
          <div className="stat-label">Verified Evidence</div>
          <div className="stat-value" style={{ color: 'var(--success)' }}>{directFactsCount}</div>
          <div className="stat-sub">{evidenceItems.length} cited claims →</div>
        </div>
        <div className="stat-card" onClick={() => dispatch({ type: 'SET_PAGE', page: 'commitments' })}>
          <div className="stat-label">Confirmed Tasks</div>
          <div className="stat-value" style={{ color: 'var(--accent)' }}>{confirmedReminders.length}</div>
          <div className="stat-sub">{transcripts.length} transcripts linked</div>
        </div>
      </div>

      {/* Main Feed */}
      {loading ? (
        <Skeleton rows={3} />
      ) : !meeting ? (
        <Card>
          <EmptyState
            pose="briefing"
            title="No upcoming meetings selected"
            description="Create a meeting or sync Google Calendar to generate your morning briefing."
            action={<Button variant="primary" onClick={() => dispatch({ type: 'SET_PAGE', page: 'meetings' })}>Open Meetings →</Button>}
          />
        </Card>
      ) : (
        <>
          <h2 className="section-heading">Needs Attention ({needsAttentionCount})</h2>
          <Card>
            {needsAttentionCount === 0 ? (
              <div style={{ fontSize: 15, color: 'var(--text-secondary)' }}>
                ✓ No unresolved conflicts or pending commitments for this meeting.
              </div>
            ) : (
              <div className="rows-stack">
                {conflicts.map((c: any, idx: number) => {
                  const key = `conflict_${idx}`;
                  if (readCards[key]) return null;
                  const expanded = !!expandedCards[key];
                  return (
                    <Row key={key} style={{ alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', cursor: 'default' }}>
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                          <span className="badge badge-danger">⚠ Conflict</span>
                          <strong>{c.topic || 'Discrepancy Detected'}</strong>
                        </div>
                        <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>{c.description}</div>
                        {expanded && (
                          <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 8 }}>
                            Sources: {c.source_a || 'A'} vs {c.source_b || 'B'} · Severity: {c.severity || 'medium'}
                          </div>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <Button variant="ghost" size="sm" onClick={() => setExpandedCards(p => ({ ...p, [key]: !p[key] }))}>
                          {expanded ? 'Less' : 'Details'}
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => setReadCards(p => ({ ...p, [key]: true }))}>
                          ✓ Resolve
                        </Button>
                      </div>
                    </Row>
                  );
                })}

                {unconfirmedReminders.map(r => {
                  const key = `rem_${r.id}`;
                  const expanded = !!expandedCards[key];
                  return (
                    <Row key={r.id} style={{ alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', cursor: 'default' }}>
                      <div style={{ flex: 1, minWidth: 220 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                          <span className="badge badge-warning">⏳ Needs confirmation</span>
                          <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                            {r.owner_name || r.responsible_person || 'You'}
                            {r.due_date ? ` · Due ${fmtShort(r.due_date)}` : ''}
                          </span>
                        </div>
                        <div style={{ fontSize: 14.5, fontWeight: 700 }}>{r.description}</div>
                        {expanded && r.source_excerpt && (
                          <div className="clay-well" style={{ marginTop: 8, fontSize: 13 }}>“{r.source_excerpt}”</div>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <Button variant="ghost" size="sm" onClick={() => setExpandedCards(p => ({ ...p, [key]: !p[key] }))}>
                          {expanded ? 'Less' : 'Details'}
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => void handleConfirmReminder(r.id)}>✓ Confirm</Button>
                        <Button variant="ghost" size="sm" onClick={() => void handleSnoozeReminder(r)}>+1d</Button>
                        <Button variant="ghost" size="sm" onClick={() => void handleDismissReminder(r.id)}>✕</Button>
                      </div>
                    </Row>
                  );
                })}
              </div>
            )}
          </Card>

          <h2 className="section-heading">Up Next — 60-Second Prep</h2>
          {!briefing ? (
            <Card>
              <EmptyState
                pose="briefing"
                title={`No briefing yet for "${meeting.title}"`}
                description="Generate an evidence-backed briefing with strategic priorities and talking points."
                action={<Button variant="primary" loading={generating} onClick={handleGenerate}>✦ Synthesize Briefing</Button>}
              />
            </Card>
          ) : (
            <div className="two-col">
              <Card style={{ opacity: readCards['summary'] ? 0.72 : 1 }}>
                <div className="card-header">
                  <div>
                    <div className="card-title">Executive Summary · v{briefing.version}</div>
                    {meeting.purpose && <div className="card-sub" style={{ marginBottom: 0 }}>{meeting.purpose}</div>}
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setReadCards(p => ({ ...p, summary: !p['summary'] }))}>
                    {readCards['summary'] ? 'Unread' : 'Mark Read'}
                  </Button>
                </div>
                <div style={{ fontSize: 15, lineHeight: 1.65, color: 'var(--text-primary)' }}>
                  {briefing.executive_summary}
                </div>
              </Card>

              <Card>
                <div className="card-header">
                  <div className="card-title">Priorities &amp; Talking Points</div>
                  <Button variant="ghost" size="sm" onClick={() => setActiveDrawer('evidence')}>
                    Evidence ({evidenceItems.length}) →
                  </Button>
                </div>
                <div className="rows-stack">
                  {(briefing.strategic_priorities ?? []).slice(0, 3).map((p: any, i: number) => (
                    <Row key={`sp-${i}`} style={{ cursor: 'default' }}>
                      <span>🎯 {typeof p === 'string' ? p : `${p.title}${p.detail ? ` — ${p.detail}` : ''}`}</span>
                    </Row>
                  ))}
                  {(briefing.talking_points ?? []).slice(0, 2).map((tp: any, i: number) => (
                    <Row key={`tp-${i}`} style={{ cursor: 'default' }}>
                      <span>💬 {typeof tp === 'string' ? tp : tp.point || JSON.stringify(tp)}</span>
                    </Row>
                  ))}
                </div>
              </Card>
            </div>
          )}

          <h2 className="section-heading no-print">Meeting Workflows</h2>
          <div className="three-col no-print">
            <Card interactive onClick={() => setActiveDrawer('inter_meeting')}>
              <div className="card-title">📋 Inter-Meeting Sync</div>
              <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                Correlate completed deliverables between this call and your prior session.
              </div>
            </Card>
            <Card interactive onClick={() => setActiveDrawer('outcomes')}>
              <div className="card-title">📝 Post-Meeting Outcomes</div>
              <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                Extract decisions, commitments, and human-approved follow-up drafts.
              </div>
            </Card>
            <Card interactive onClick={() => setActiveDrawer('transcripts')}>
              <div className="card-title">🎙️ Transcripts ({transcripts.length})</div>
              <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
                Ingest verified call transcripts for downstream evidence extraction.
              </div>
            </Card>
          </div>
        </>
      )}

      {/* Slide-Over Workspace Drawers */}
      <Drawer
        open={!!activeDrawer}
        onClose={() => setActiveDrawer(null)}
        title={
          activeDrawer === 'inter_meeting'
            ? 'Inter-Meeting Task Sync'
            : activeDrawer === 'outcomes'
              ? 'Post-Meeting Outcomes & Follow-Up'
              : activeDrawer === 'transcripts'
                ? 'Meeting Transcripts'
                : 'Epistemic Evidence Citations'
        }
      >
        {activeDrawer === 'evidence' && (
          evidenceItems.length === 0 ? (
            <EmptyState pose="briefing" title="No evidence attached" description="Re-synthesize briefing or upload documents to populate citations." />
          ) : (
            <div className="rows-stack">
              {evidenceItems.map((ev: any) => (
                <Row key={ev.id} style={{ flexDirection: 'column', alignItems: 'flex-start', cursor: 'default' }}>
                  <span className={`badge ${ev.source_type === 'direct_fact' ? 'badge-fact' : 'badge-inferred'}`}>
                    {ev.source_type}
                  </span>
                  <div style={{ fontWeight: 700 }}>{ev.claim_text}</div>
                  {ev.quote_or_content && <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>“{ev.quote_or_content}”</div>}
                </Row>
              ))}
            </div>
          )
        )}

        {activeDrawer === 'inter_meeting' && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 14, color: 'var(--text-secondary)' }}>Paste or upload progress report:</span>
              <Button variant="ghost" size="sm" onClick={() => setTaskReportText(SAMPLE_INTER_MEETING_REPORT)}>Load Sample</Button>
            </div>
            <Textarea rows={7} value={taskReportText} onChange={e => setTaskReportText(e.target.value)} placeholder="Paste progress updates executed since the prior call…" />
            <input type="file" accept=".txt,.md,.pdf,.docx" onChange={e => setTaskReportFile(e.target.files?.[0] || null)} />
            <Button variant="primary" loading={syncingReport} disabled={!taskReportText.trim() && !taskReportFile} onClick={handleSyncTaskReport}>
              ✓ Sync Reminders &amp; Briefing
            </Button>
            {syncResult && (
              <div className="clay-well">
                <strong style={{ color: 'var(--success)' }}>
                  {syncResult.total_completed} Completed · {syncResult.total_in_progress} In Progress
                </strong>
                <div style={{ fontSize: 14, marginTop: 6 }}>{syncResult.summary_of_progress}</div>
              </div>
            )}
          </>
        )}

        {activeDrawer === 'outcomes' && (
          <>
            <Textarea rows={6} value={postMeetingNotes} onChange={e => setPostMeetingNotes(e.target.value)} placeholder="Paste post-meeting notes or agreed next steps…" />
            <Button variant="primary" loading={analyzingOutcome} disabled={!postMeetingNotes.trim()} onClick={handleAnalyzeOutcome}>
              ✦ Extract Outcomes &amp; Draft
            </Button>
            {outcomeResult && (
              <div className="clay-well" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <div className="field-label" style={{ color: 'var(--success)' }}>Decisions</div>
                  {(outcomeResult.decisions_made || []).map((d: string, i: number) => <div key={i}>• {d}</div>)}
                </div>
                {outcomeResult.follow_up_draft && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button variant="primary" size="sm" onClick={() => setFollowUpDrawerOpen(true)}>
                      <MailIcon size={14} /> Approve &amp; Send
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard.writeText(outcomeResult.follow_up_draft.body || '');
                        toast('Draft copied', 'info', '📋');
                      }}
                    >
                      Copy Draft
                    </Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {activeDrawer === 'transcripts' && (
          <>
            <Textarea rows={6} value={transcriptText} onChange={e => setTranscriptText(e.target.value)} placeholder="Paste consent-verified transcript text…" />
            <Button variant="primary" loading={uploadingTranscript} disabled={!transcriptText.trim()} onClick={handleTranscriptUpload}>
              ✓ Ingest Transcript
            </Button>
            <div className="rows-stack">
              {transcripts.map((t: any) => (
                <Row key={t.id} style={{ cursor: 'default' }}>
                  <strong>{t.source_type}</strong> · {t.source_platform || 'Manual'} · {t.completeness} ({t.processing_status})
                </Row>
              ))}
            </div>
          </>
        )}
      </Drawer>

      {meeting && (
        <FollowUpEmailDrawer
          open={followUpDrawerOpen}
          meetingId={meeting.id}
          meetingTitle={meeting.title}
          draft={outcomeResult?.follow_up_draft || null}
          onClose={() => setFollowUpDrawerOpen(false)}
        />
      )}
    </div>
  );
}
