import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { authApi, integrationsApi, systemApi } from '../api';
import type { IntegrationHealth } from '../api';
import { useApp, useToast } from '../store';
import { ExecDuo } from '../components/ExecDuo';
import { Button, Card, Chip, Drawer, EmptyState, Input, Row, Select, Skeleton } from '../components/clay';

type ConnectorCategory = 'Calendar & Docs' | 'Communication & Meeting Bots' | 'Memory & Knowledge';
type ConnectorStatus = 'connected' | 'needs_attention' | 'available';
type MorphState = 'idle' | 'loading' | 'success';

interface ConnectorDef {
  id: 'google_workspace' | 'openclaw' | 'google_meet' | 'zoom' | 'microsoft_teams' | 'hindsight';
  name: string;
  category: ConnectorCategory;
  shortDesc: string;
  badgeText: string;
  iconGlyph: string;
  setupMode: 'oauth' | 'two_step' | 'system_managed';
  scopes: string[];
  integrationType?: 'openclaw' | 'google_meet' | 'zoom' | 'microsoft_teams';
}

const CONNECTORS: ConnectorDef[] = [
  {
    id: 'google_workspace',
    name: 'Google Workspace',
    category: 'Calendar & Docs',
    shortDesc: 'Two-way Calendar sync, Drive agendas, and Gmail context retrieval.',
    badgeText: '1-Click OAuth',
    iconGlyph: 'G',
    setupMode: 'oauth',
    scopes: ['calendar.readonly', 'calendar.events', 'drive.readonly', 'gmail.readonly'],
  },
  {
    id: 'openclaw',
    name: 'OpenClaw Meeting Agent',
    category: 'Communication & Meeting Bots',
    shortDesc: 'Consent-gated attendance, live transcript capture, and company recon.',
    badgeText: 'Guided Setup',
    iconGlyph: '◈',
    setupMode: 'two_step',
    integrationType: 'openclaw',
    scopes: ['meeting.join_consent', 'transcript.capture', 'speaker.diarization'],
  },
  {
    id: 'google_meet',
    name: 'Google Meet Bot',
    category: 'Communication & Meeting Bots',
    shortDesc: 'Join Google Meet calls automatically or on demand for transcripts.',
    badgeText: 'Guided Setup',
    iconGlyph: 'M',
    setupMode: 'two_step',
    integrationType: 'google_meet',
    scopes: ['meet.attendance', 'transcript.capture'],
  },
  {
    id: 'zoom',
    name: 'Zoom Workplace',
    category: 'Communication & Meeting Bots',
    shortDesc: 'Sync Zoom meetings, recording transcripts, and post-call extraction.',
    badgeText: 'Guided Setup',
    iconGlyph: 'Z',
    setupMode: 'two_step',
    integrationType: 'zoom',
    scopes: ['zoom.join_bot', 'transcript.sync'],
  },
  {
    id: 'microsoft_teams',
    name: 'Microsoft Teams',
    category: 'Communication & Meeting Bots',
    shortDesc: 'Enterprise Teams call attendance rules and safe transcript ingestion.',
    badgeText: 'Guided Setup',
    iconGlyph: 'T',
    setupMode: 'two_step',
    integrationType: 'microsoft_teams',
    scopes: ['teams.call_join', 'transcript.read'],
  },
  {
    id: 'hindsight',
    name: 'Hindsight Memory Bank',
    category: 'Memory & Knowledge',
    shortDesc: 'Cross-meeting memory store for people, projects, and promises.',
    badgeText: 'System Connected',
    iconGlyph: '✦',
    setupMode: 'system_managed',
    scopes: ['memory.retain', 'memory.recall', 'memory.reflect'],
  },
];

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'Just synced';
  const diffMs = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) return 'Synced just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Synced just now';
  if (mins < 60) return `Synced ${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `Synced ${hrs}h ago`;
  return `Synced ${Math.floor(hrs / 24)}d ago`;
}

export default function IntegrationsPage() {
  const { dispatch } = useApp();
  const toast = useToast();

  const [loading, setLoading] = useState(true);
  const [googleStatus, setGoogleStatus] = useState<any>(null);
  const [meetingHealth, setMeetingHealth] = useState<Record<string, IntegrationHealth>>({});
  const [hindsightInfo, setHindsightInfo] = useState<{ status: string; endpoint?: string }>({ status: 'unknown' });

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | ConnectorCategory>('All');
  const [morphMap, setMorphMap] = useState<Record<string, MorphState>>({});

  const [drawerMode, setDrawerMode] = useState<'setup' | 'manage' | null>(null);
  const [activeConnector, setActiveConnector] = useState<ConnectorDef | null>(null);
  const [setupStep, setSetupStep] = useState<1 | 2>(1);

  const [cfgEnabled, setCfgEnabled] = useState(true);
  const [cfgMode, setCfgMode] = useState<'manual' | 'automatic' | 'disabled'>('manual');
  const [cfgTranscript, setCfgTranscript] = useState(true);
  const [cfgAutoLeave, setCfgAutoLeave] = useState(true);
  const [cfgJoinMinutes, setCfgJoinMinutes] = useState(2);
  const [consentChecked, setConsentChecked] = useState(false);

  const [syncingCalendar, setSyncingCalendar] = useState(false);
  const [runningDiag, setRunningDiag] = useState(false);
  const [diagResult, setDiagResult] = useState<any>(null);
  const [memoryQuery, setMemoryQuery] = useState('');
  const [memoryResults, setMemoryResults] = useState<any[] | null>(null);
  const [recallingMemory, setRecallingMemory] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    dispatch({ type: 'SET_SYNCING', value: true, label: 'Refreshing integrations…' });
    try {
      const [gRes, hRes, sysRes] = await Promise.allSettled([
        integrationsApi.googleStatus(),
        integrationsApi.health(),
        systemApi.health(),
      ]);
      if (gRes.status === 'fulfilled') setGoogleStatus(gRes.value);
      if (hRes.status === 'fulfilled') {
        const map: Record<string, IntegrationHealth> = {};
        for (const row of hRes.value?.integrations ?? []) map[row.integration_type] = row;
        setMeetingHealth(map);
      }
      if (sysRes.status === 'fulfilled') {
        const mem = sysRes.value?.dependencies?.memory_service;
        setHindsightInfo({ status: mem?.status ?? 'unknown', endpoint: mem?.endpoint });
      }
    } catch (e: any) {
      toast(e.message ?? 'Failed to load integrations', 'error', '✕');
    } finally {
      setLoading(false);
      dispatch({ type: 'SET_SYNCING', value: false });
    }
  }, [dispatch, toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const setCardMorph = (id: string, next: MorphState) => {
    setMorphMap(prev => ({ ...prev, [id]: next }));
    if (next === 'success') {
      setTimeout(() => setMorphMap(prev => ({ ...prev, [id]: 'idle' })), 1800);
    }
  };

  const getStatusFor = useCallback(
    (c: ConnectorDef): { status: ConnectorStatus; timestamp?: string; errorMsg?: string } => {
      if (c.id === 'google_workspace') {
        const connected = Boolean(googleStatus?.connected);
        const rawStatus = String(googleStatus?.status ?? '').toLowerCase();
        if (connected && ['expired', 'error', 'revoked'].includes(rawStatus)) {
          return { status: 'needs_attention', timestamp: 'Token expired', errorMsg: 'OAuth token requires refresh' };
        }
        if (connected) {
          return {
            status: 'connected',
            timestamp: googleStatus?.updated_at ? formatRelativeTime(googleStatus.updated_at) : 'OAuth active',
          };
        }
        return { status: 'available' };
      }
      if (c.id === 'hindsight') {
        if (hindsightInfo.status === 'connected') return { status: 'connected', timestamp: 'Live API connected' };
        if (hindsightInfo.status === 'degraded' || hindsightInfo.status === 'error') {
          return { status: 'needs_attention', errorMsg: 'Check HINDSIGHT_API_KEY' };
        }
        return { status: 'available' };
      }
      const h = c.integrationType ? meetingHealth[c.integrationType] : undefined;
      if (!h || (!h.is_enabled && h.attendance_mode === 'disabled')) return { status: 'available' };
      if (['error', 'revoked', 'degraded'].includes(h.health_status)) {
        return { status: 'needs_attention', errorMsg: h.health_error_message ?? `Status: ${h.health_status}` };
      }
      return {
        status: 'connected',
        timestamp: h.last_sync_at ? formatRelativeTime(h.last_sync_at) : `Mode: ${h.attendance_mode}`,
      };
    },
    [googleStatus, hindsightInfo, meetingHealth]
  );

  const { connectedList, discoverList } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchesSearch = (c: ConnectorDef) =>
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.shortDesc.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q);
    const conn: ConnectorDef[] = [];
    const disc: ConnectorDef[] = [];
    for (const c of CONNECTORS) {
      const { status } = getStatusFor(c);
      if (status === 'connected' || status === 'needs_attention') conn.push(c);
      else if (matchesSearch(c) && (categoryFilter === 'All' || c.category === categoryFilter)) disc.push(c);
    }
    return { connectedList: conn, discoverList: disc };
  }, [categoryFilter, getStatusFor, search]);

  const triggerGoogleOAuth = async (connectorId = 'google_workspace') => {
    setCardMorph(connectorId, 'loading');
    try {
      const redirectUri = `${window.location.origin}/auth/google/callback`;
      const state = Math.random().toString(36).slice(2);
      sessionStorage.setItem('oauth_state', state);
      const res = await authApi.getGoogleAuthUrl(redirectUri, true, state);
      setCardMorph(connectorId, 'success');
      window.location.href = res.authorization_url;
    } catch (e: any) {
      setCardMorph(connectorId, 'idle');
      toast(e.message ?? 'Could not start Google OAuth flow', 'error', '✕');
    }
  };

  const openManageDrawer = async (c: ConnectorDef) => {
    setActiveConnector(c);
    setDrawerMode('manage');
    setConfirmDisconnect(false);
    setDiagResult(null);
    setMemoryResults(null);
    if (c.integrationType) {
      const existing = meetingHealth[c.integrationType];
      setCfgEnabled(existing?.is_enabled ?? true);
      setCfgMode((existing?.attendance_mode as any) || 'manual');
      setCfgTranscript(existing?.transcript_capture_enabled ?? true);
      try {
        const fullCfg = await integrationsApi.getMeetingConfig(c.integrationType);
        if (fullCfg) {
          setCfgEnabled(Boolean(fullCfg.is_enabled));
          setCfgMode(fullCfg.attendance_mode ?? 'manual');
          setCfgTranscript(Boolean(fullCfg.transcript_capture_enabled));
          setCfgAutoLeave(fullCfg.auto_leave_on_end ?? true);
          setCfgJoinMinutes(fullCfg.join_before_minutes ?? 2);
        }
      } catch { }
    }
  };

  const openSetupDrawer = async (c: ConnectorDef) => {
    if (c.setupMode === 'oauth') {
      await triggerGoogleOAuth(c.id);
      return;
    }
    if (c.setupMode === 'system_managed') {
      await openManageDrawer(c);
      return;
    }
    setActiveConnector(c);
    setDrawerMode('setup');
    setSetupStep(1);
    setConsentChecked(false);
    setDiagResult(null);
    setConfirmDisconnect(false);
    setCfgEnabled(true);
    setCfgMode('manual');
    setCfgTranscript(true);
    setCfgAutoLeave(true);
    setCfgJoinMinutes(2);
  };

  const closeDrawer = () => {
    setDrawerMode(null);
    setActiveConnector(null);
    setConfirmDisconnect(false);
  };

  const saveMeetingConfig = async () => {
    if (!activeConnector?.integrationType) return;
    const id = activeConnector.id;
    setCardMorph(id, 'loading');
    try {
      await integrationsApi.configureMeeting(activeConnector.integrationType, {
        is_enabled: cfgEnabled,
        attendance_mode: cfgEnabled ? cfgMode : 'disabled',
        transcript_capture_enabled: cfgTranscript,
        auto_leave_on_end: cfgAutoLeave,
        join_before_minutes: cfgJoinMinutes,
        allowed_meeting_types: [],
        eligible_platforms: [activeConnector.integrationType],
        attendance_rules: {},
      });
      setCardMorph(id, 'success');
      toast(`${activeConnector.name} configuration saved`, 'success', '✓');
      await loadAll();
      setTimeout(() => closeDrawer(), 400);
    } catch (e: any) {
      setCardMorph(id, 'idle');
      toast(e.message ?? 'Failed to save configuration', 'error', '✕');
    }
  };

  const handleDisconnect = async () => {
    if (!activeConnector) return;
    try {
      if (activeConnector.id === 'google_workspace') await integrationsApi.disconnectGoogle();
      else if (activeConnector.integrationType) await integrationsApi.removeMeeting(activeConnector.integrationType);
      toast(`${activeConnector.name} disconnected`, 'info', 'ℹ');
      closeDrawer();
      await loadAll();
    } catch (e: any) {
      toast(e.message ?? 'Failed to disconnect', 'error', '✕');
    }
  };

  const handleCalendarSync = async () => {
    setSyncingCalendar(true);
    try {
      const res: any = await integrationsApi.calendarSync(true);
      toast(`Synced ${res?.synced_count ?? res?.events_synced ?? 0} calendar events`, 'success', '✓');
      await loadAll();
    } catch (e: any) {
      toast(e.message ?? 'Calendar sync failed', 'error', '✕');
    } finally {
      setSyncingCalendar(false);
    }
  };

  const handleOpenClawDiagnostics = async () => {
    setRunningDiag(true);
    try {
      const res = await integrationsApi.runOpenClawDiagnostics();
      setDiagResult(res);
      toast(res.available ? 'OpenClaw gateway live' : 'Diagnostics completed', 'success', '✓');
    } catch (e: any) {
      toast(e.message ?? 'Diagnostics failed', 'error', '✕');
    } finally {
      setRunningDiag(false);
    }
  };

  const handleRecallMemory = async (e: FormEvent) => {
    e.preventDefault();
    if (!memoryQuery.trim()) return;
    setRecallingMemory(true);
    try {
      const res = await integrationsApi.recallMemory(memoryQuery.trim());
      setMemoryResults(res?.memories ?? []);
    } catch (e: any) {
      toast(e.message ?? 'Memory recall failed', 'error', '✕');
    } finally {
      setRecallingMemory(false);
    }
  };

  return (
    <div className="page-body">
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <ExecDuo pose="integrations" size={110} />
            <div>
              <h1 className="page-title">Integrations</h1>
              <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>
                Connected calendars, OpenClaw meeting capture, and memory banks.
              </div>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void loadAll()} loading={loading}>
            ↻ Refresh Status
          </Button>
        </div>
      </Card>

      <h2 className="section-heading">Connected ({connectedList.length})</h2>
      {loading ? (
        <Skeleton rows={2} />
      ) : connectedList.length === 0 ? (
        <Card>
          <EmptyState
            pose="integrations"
            title="No integrations connected yet"
            description="Connect Google Workspace for calendar sync or configure OpenClaw below."
            action={
              <Button variant="primary" loading={morphMap['google_workspace'] === 'loading'} onClick={() => void triggerGoogleOAuth()}>
                Connect Google Workspace
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="two-col">
          {connectedList.map(c => {
            const info = getStatusFor(c);
            const isWarn = info.status === 'needs_attention';
            return (
              <Card key={c.id} interactive onClick={() => void openManageDrawer(c)}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div className="user-avatar">{c.iconGlyph}</div>
                    <div>
                      <div className="card-title">{c.name}</div>
                      <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                        {isWarn ? info.errorMsg ?? 'Needs attention' : info.timestamp}
                      </div>
                    </div>
                  </div>
                  <span className={`badge ${isWarn ? 'badge-warning' : 'badge-ready'}`}>
                    {isWarn ? '⚠ Needs Attention' : '✓ Connected'}
                  </span>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <h2 className="section-heading">Discover</h2>
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(['All', 'Calendar & Docs', 'Communication & Meeting Bots', 'Memory & Knowledge'] as const).map(cat => (
              <Chip key={cat} active={categoryFilter === cat} onClick={() => setCategoryFilter(cat)}>
                {cat}
              </Chip>
            ))}
          </div>
          <div style={{ width: 240 }}>
            <Input placeholder="Search integrations…" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
        </div>
      </Card>

      {discoverList.length === 0 ? (
        <Card>
          <EmptyState pose={search ? 'integrations' : 'success'} title={search ? 'No matching integrations' : 'All integrations connected'} description="Manage active connectors above." />
        </Card>
      ) : (
        <div className="two-col">
          {discoverList.map(c => (
            <Card key={c.id}>
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div className="user-avatar">{c.iconGlyph}</div>
                  <div>
                    <div className="card-title">{c.name}</div>
                    <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{c.category}</div>
                  </div>
                </div>
                <span className="badge badge-indigo">{c.badgeText}</span>
              </div>

              <div style={{ fontSize: 14, color: 'var(--text-secondary)' }}>{c.shortDesc}</div>

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button variant="secondary" size="sm" loading={morphMap[c.id] === 'loading'} onClick={() => void openSetupDrawer(c)}>
                  Connect →
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Guided Setup / Manage Drawer */}
      <Drawer
        open={Boolean(drawerMode && activeConnector)}
        onClose={closeDrawer}
        title={activeConnector?.name || ''}
        subtitle={
          drawerMode === 'setup'
            ? `Guided Setup · Step ${setupStep} of 2`
            : activeConnector?.category
        }
        icon={activeConnector && <div className="user-avatar">{activeConnector.iconGlyph}</div>}
      >
        {activeConnector && drawerMode === 'setup' && (
          setupStep === 1 ? (
            <>
              <div className="card-title">Step 1: Confirm Scopes &amp; Consent Rules</div>
              <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: 0 }}>
                {activeConnector.name} strictly enforces consent gating and draft-only external communication.
              </p>
              <div className="clay-well" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {activeConnector.scopes.map(s => <span key={s} className="badge badge-indigo">{s}</span>)}
              </div>
              {activeConnector.id === 'openclaw' && (
                <div className="clay-well" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <span>
                    {diagResult
                      ? `OpenClaw: ${diagResult.available ? 'Live' : 'Offline'} (${diagResult.mode})`
                      : 'Verify local OpenClaw runtime'}
                  </span>
                  <Button variant="secondary" size="sm" loading={runningDiag} onClick={() => void handleOpenClawDiagnostics()}>
                    Test
                  </Button>
                </div>
              )}
              <label className="clay-well" style={{ display: 'flex', gap: 12, cursor: 'pointer', fontSize: 14 }}>
                <input type="checkbox" checked={consentChecked} onChange={e => setConsentChecked(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--accent)' }} />
                <span>I authorize {activeConnector.name} under strict consent and draft-only invariants.</span>
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                <Button variant="ghost" onClick={closeDrawer}>Cancel</Button>
                <Button variant="primary" disabled={!consentChecked} onClick={() => setSetupStep(2)}>Continue →</Button>
              </div>
            </>
          ) : (
            <>
              <div className="card-title">Step 2: Choose Attendance Rules</div>
              <Select label="Attendance Mode" value={cfgMode} onChange={e => setCfgMode(e.target.value as any)}>
                <option value="manual">Manual — Join only when requested</option>
                <option value="automatic">Automatic — Auto-join eligible calls</option>
              </Select>
              <Input label="Join Lead Time (minutes)" type="number" min={0} max={30} value={cfgJoinMinutes} onChange={e => setCfgJoinMinutes(Number(e.target.value) || 0)} />
              <div className="clay-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Capture Transcripts</span>
                <button type="button" className={`toggle-switch ${cfgTranscript ? 'on' : ''}`} onClick={() => setCfgTranscript(v => !v)}><span className="toggle-knob" /></button>
              </div>
              <div className="clay-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Auto-Leave on Call End</span>
                <button type="button" className={`toggle-switch ${cfgAutoLeave ? 'on' : ''}`} onClick={() => setCfgAutoLeave(v => !v)}><span className="toggle-knob" /></button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <Button variant="ghost" onClick={() => setSetupStep(1)}>← Back</Button>
                <Button variant="primary" loading={morphMap[activeConnector.id] === 'loading'} onClick={() => void saveMeetingConfig()}>
                  Complete Connection
                </Button>
              </div>
            </>
          )
        )}

        {activeConnector && drawerMode === 'manage' && (
          <>
            {activeConnector.id === 'google_workspace' && (
              <>
                <div className="clay-well">
                  <div className="field-label">Connected Account</div>
                  <strong>{googleStatus?.email ?? 'Authorized Workspace'}</strong>
                </div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <Button variant="primary" size="sm" loading={syncingCalendar} onClick={() => void handleCalendarSync()}>↻ Sync Calendar Now</Button>
                  <Button variant="secondary" size="sm" onClick={() => void triggerGoogleOAuth('google_workspace')}>Re-authorize</Button>
                </div>
              </>
            )}

            {activeConnector.id === 'hindsight' && (
              <>
                <div className="clay-well">
                  <div className="field-label">Endpoint</div>
                  <strong>{hindsightInfo.endpoint ?? 'https://api.hindsight.ai'}</strong>
                </div>
                <form onSubmit={handleRecallMemory} style={{ display: 'flex', gap: 10 }}>
                  <div style={{ flex: 1 }}>
                    <Input placeholder="Search Hindsight memory…" value={memoryQuery} onChange={e => setMemoryQuery(e.target.value)} />
                  </div>
                  <Button type="submit" variant="primary" size="sm" loading={recallingMemory}>Recall</Button>
                </form>
                {memoryResults && (
                  <div className="rows-stack">
                    {memoryResults.map((m: any, i: number) => (
                      <Row key={i} style={{ cursor: 'default' }}>{m.text ?? m.content ?? JSON.stringify(m)}</Row>
                    ))}
                  </div>
                )}
              </>
            )}

            {activeConnector.integrationType && (
              <>
                <div className="clay-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Integration Enabled</span>
                  <button type="button" className={`toggle-switch ${cfgEnabled ? 'on' : ''}`} onClick={() => setCfgEnabled(v => !v)}><span className="toggle-knob" /></button>
                </div>
                <Select label="Attendance Mode" value={cfgMode} onChange={e => setCfgMode(e.target.value as any)}>
                  <option value="manual">Manual (Explicit Request)</option>
                  <option value="automatic">Automatic Attendance</option>
                  <option value="disabled">Disabled</option>
                </Select>
                <div className="clay-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>Transcript Capture</span>
                  <button type="button" className={`toggle-switch ${cfgTranscript ? 'on' : ''}`} onClick={() => setCfgTranscript(v => !v)}><span className="toggle-knob" /></button>
                </div>
                {activeConnector.id === 'openclaw' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <Button variant="secondary" size="sm" loading={runningDiag} onClick={() => void handleOpenClawDiagnostics()}>
                      Run OpenClaw Diagnostics
                    </Button>
                    {diagResult && (
                      <div className="clay-well" style={{ fontSize: 13 }}>
                        Mode: <strong>{diagResult.mode}</strong> · Available: <strong>{diagResult.available ? 'Yes' : 'No'}</strong>
                      </div>
                    )}
                  </div>
                )}
                <Button variant="primary" loading={morphMap[activeConnector.id] === 'loading'} onClick={() => void saveMeetingConfig()}>
                  Save Changes
                </Button>
              </>
            )}

            {activeConnector.setupMode !== 'system_managed' && (
              <div className="clay-well" style={{ background: 'var(--danger-soft)', marginTop: 12 }}>
                <strong style={{ color: 'var(--danger)' }}>Disconnect {activeConnector.name}</strong>
                <p style={{ fontSize: 13, margin: '6px 0 12px' }}>Stops incoming sync without deleting existing briefings.</p>
                {!confirmDisconnect ? (
                  <Button variant="danger" size="sm" onClick={() => setConfirmDisconnect(true)}>Disconnect</Button>
                ) : (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button variant="danger" size="sm" onClick={() => void handleDisconnect()}>Confirm</Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDisconnect(false)}>Cancel</Button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </Drawer>
    </div>
  );
}
