import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp, useToast } from '../store';
import {
  briefingsApi,
  integrationsApi,
  preferencesApi,
  removeToken,
  setToken,
  usersApi,
  type IntegrationHealth,
} from '../api';
import { MoonIcon, SunIcon } from '../components/Icons';
import { ExecDuo } from '../components/ExecDuo';
import { Button, Card, Input, Row, Select, Skeleton } from '../components/clay';

type SettingsSection = 'profile' | 'general' | 'appearance' | 'notifications' | 'integrations' | 'security';

interface TextBaseline {
  fullName: string;
  timezone: string;
  budgetUsd: string;
  apiUrl: string;
  token: string;
}

const NAV_ITEMS: { id: SettingsSection; label: string; icon: string }[] = [
  { id: 'profile', label: 'Profile', icon: '○' },
  { id: 'general', label: 'General', icon: '⚙' },
  { id: 'appearance', label: 'Appearance', icon: '◐' },
  { id: 'notifications', label: 'Notifications', icon: '◔' },
  { id: 'integrations', label: 'Integrations', icon: '⊕' },
  { id: 'security', label: 'Security', icon: '◈' },
];

export default function SettingsPage() {
  const { state, dispatch } = useApp();
  const toast = useToast();

  const [section, setSection] = useState<SettingsSection>('profile');
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [currentSpend, setCurrentSpend] = useState(0);

  const [fullName, setFullName] = useState('');
  const [timezone, setTimezone] = useState('UTC');
  const [budgetUsd, setBudgetUsd] = useState('25');
  const [apiUrl, setApiUrl] = useState(
    localStorage.getItem('mpa_api_url') ?? import.meta.env.VITE_API_URL ?? 'http://localhost:8000'
  );
  const [token, setTokenInput] = useState(localStorage.getItem('mpa_token') ?? '');

  const [baseline, setBaseline] = useState<TextBaseline>({
    fullName: '',
    timezone: 'UTC',
    budgetUsd: '25',
    apiUrl: localStorage.getItem('mpa_api_url') ?? import.meta.env.VITE_API_URL ?? 'http://localhost:8000',
    token: localStorage.getItem('mpa_token') ?? '',
  });
  const [savingText, setSavingText] = useState(false);

  const [briefingFormat, setBriefingFormat] = useState<'standard' | 'concise' | 'detailed'>('standard');
  const [leadHours, setLeadHours] = useState<number>(2);
  const [autoEnrich, setAutoEnrich] = useState<boolean>(true);
  const [includeMemoryContext, setIncludeMemoryContext] = useState<boolean>(true);

  const [morningDigest, setMorningDigest] = useState<boolean>(true);
  const [deadlineAlerts, setDeadlineAlerts] = useState<boolean>(true);
  const [prepReadyNotice, setPrepReadyNotice] = useState<boolean>(false);
  const [digestWindow, setDigestWindow] = useState<string>('08:00');
  const [digestRecipient, setDigestRecipient] = useState<string>(() => localStorage.getItem('mpa_digest_recipient') || state.user?.email || '');
  const [sendingDigest, setSendingDigest] = useState<boolean>(false);

  const [googleConnected, setGoogleConnected] = useState(false);
  const [googleEmail, setGoogleEmail] = useState<string | undefined>();
  const [meetingConnectors, setMeetingConnectors] = useState<IntegrationHealth[]>([]);

  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [confirmDeleteText, setConfirmDeleteText] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const [meRes, prefRes, gRes, hRes] = await Promise.allSettled([
        usersApi.me(),
        preferencesApi.list(),
        integrationsApi.googleStatus(),
        integrationsApi.health(),
      ]);

      const storedUrl = localStorage.getItem('mpa_api_url') ?? import.meta.env.VITE_API_URL ?? 'http://localhost:8000';
      const storedToken = localStorage.getItem('mpa_token') ?? '';

      if (meRes.status === 'fulfilled') {
        const u = meRes.value;
        const nextName = u.full_name ?? '';
        const nextTz = u.timezone ?? 'UTC';
        const nextBudget = String(u.monthly_budget_usd ?? 25);

        setEmail(u.email ?? '');
        setCurrentSpend(Number(u.current_month_spend_usd ?? 0));
        setFullName(nextName);
        setTimezone(nextTz);
        setBudgetUsd(nextBudget);
        setBriefingFormat(u.briefing_format_preference ?? 'standard');
        setLeadHours(u.prep_lead_time_hours ?? 2);
        setBaseline({ fullName: nextName, timezone: nextTz, budgetUsd: nextBudget, apiUrl: storedUrl, token: storedToken });
      }

      if (prefRes.status === 'fulfilled') {
        const prefs = prefRes.value ?? [];
        const findVal = (key: string) => prefs.find(p => p.key === key && p.confidence > 0)?.value;
        if (typeof findVal('auto_enrich_attendees') === 'boolean') setAutoEnrich(findVal('auto_enrich_attendees'));
        if (typeof findVal('include_memory_context') === 'boolean') setIncludeMemoryContext(findVal('include_memory_context'));
        if (typeof findVal('notify_morning_digest') === 'boolean') setMorningDigest(findVal('notify_morning_digest'));
        if (typeof findVal('notify_deadline_alerts') === 'boolean') setDeadlineAlerts(findVal('notify_deadline_alerts'));
        if (typeof findVal('notify_prep_ready') === 'boolean') setPrepReadyNotice(findVal('notify_prep_ready'));
        if (typeof findVal('digest_delivery_window') === 'string') setDigestWindow(findVal('digest_delivery_window'));
      }

      if (gRes.status === 'fulfilled') {
        setGoogleConnected(Boolean(gRes.value?.connected));
        setGoogleEmail(gRes.value?.email);
      }
      if (hRes.status === 'fulfilled') setMeetingConnectors(hRes.value?.integrations ?? []);
    } catch (e: any) {
      toast(e.message ?? 'Could not load settings', 'error', '✕');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const isDirty = useMemo(
    () =>
      fullName !== baseline.fullName ||
      timezone !== baseline.timezone ||
      budgetUsd !== baseline.budgetUsd ||
      apiUrl !== baseline.apiUrl ||
      token !== baseline.token,
    [apiUrl, baseline, budgetUsd, fullName, timezone, token]
  );

  const handleDiscard = () => {
    setFullName(baseline.fullName);
    setTimezone(baseline.timezone);
    setBudgetUsd(baseline.budgetUsd);
    setApiUrl(baseline.apiUrl);
    setTokenInput(baseline.token);
    toast('Changes discarded', 'info', 'ℹ');
  };

  const handleSaveTextFields = async () => {
    const parsedBudget = Number(budgetUsd);
    if (Number.isNaN(parsedBudget) || parsedBudget < 5) {
      toast('Monthly AI budget must be at least $5 USD', 'error', '✕');
      return;
    }
    setSavingText(true);
    try {
      const cleanedUrl = apiUrl.trim().replace(/\/$/, '');
      if (cleanedUrl) localStorage.setItem('mpa_api_url', cleanedUrl);
      if (token !== baseline.token) {
        if (token.trim()) setToken(token.trim());
        else removeToken();
      }

      if (fullName !== baseline.fullName || timezone !== baseline.timezone || budgetUsd !== baseline.budgetUsd) {
        const updated = await usersApi.updateMe({
          full_name: fullName.trim() || undefined,
          timezone: timezone.trim() || 'UTC',
          monthly_budget_usd: parsedBudget,
        });
        dispatch({ type: 'UPDATE_USER', user: updated });
      }
      setBaseline({ fullName, timezone, budgetUsd, apiUrl: cleanedUrl || apiUrl, token: token.trim() });
      toast('Saved', 'success', '✓');
    } catch (e: any) {
      toast(e.message ?? 'Failed to save changes', 'error', '✕');
    } finally {
      setSavingText(false);
    }
  };

  const autoSaveUserSetting = async (patch: { briefing_format_preference?: 'standard' | 'concise' | 'detailed'; prep_lead_time_hours?: number }) => {
    try {
      const updated = await usersApi.updateMe(patch);
      dispatch({ type: 'UPDATE_USER', user: updated });
      toast('Saved', 'success', '✓');
    } catch (e: any) {
      toast(e.message ?? 'Failed to update', 'error', '✕');
    }
  };

  const autoSavePreference = async (
    dimension: 'briefing_format' | 'topic_priority' | 'preparation_timing',
    key: string,
    value: any
  ) => {
    try {
      await preferencesApi.set({ dimension, scope: 'global', scope_id: '', key, value });
      toast('Saved', 'success', '✓');
    } catch (e: any) {
      toast(e.message ?? 'Could not save', 'error', '✕');
    }
  };

  const handleClearLocalSession = () => {
    localStorage.removeItem('mpa_token');
    localStorage.removeItem('mpa_api_url');
    removeToken();
    dispatch({ type: 'LOGOUT' });
    toast('Local session cleared', 'info', 'ℹ');
    setConfirmClearCache(false);
  };

  const handleDeleteAccount = async () => {
    if (confirmDeleteText.trim().toUpperCase() !== 'DELETE') {
      toast('Type DELETE to confirm', 'error', '✕');
      return;
    }
    setDeletingAccount(true);
    try {
      await usersApi.deleteMe();
      localStorage.removeItem('mpa_token');
      removeToken();
      dispatch({ type: 'LOGOUT' });
      toast('Account deleted', 'info', 'ℹ');
    } catch (e: any) {
      toast(e.message ?? 'Account deletion failed', 'error', '✕');
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="page-body">
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <ExecDuo pose="settings" size={110} />
          <div>
            <h1 className="page-title">Settings</h1>
            <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>
              Profile, theme, notifications, and workspace security controls.
            </div>
          </div>
        </div>
      </Card>

      <div className="settings-shell">
        <nav className="settings-nav" aria-label="Settings sections">
          {NAV_ITEMS.map(item => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${section === item.id ? 'active' : ''}`}
              onClick={() => setSection(item.id)}
            >
              <span>{item.icon}</span>
              <span>{item.label}</span>
            </button>
          ))}
        </nav>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 720, width: '100%' }}>
          {loading ? (
            <Skeleton rows={3} />
          ) : (
            <>
              {section === 'profile' && (
                <>
                  <Card>
                    <div className="card-title">Executive Identity</div>
                    <Input label="Full Name" placeholder="Your name" value={fullName} onChange={e => setFullName(e.target.value)} />
                    <Input label="Email Address" value={email} disabled style={{ opacity: 0.7 }} />
                    <Input label="Local Timezone" value={timezone} onChange={e => setTimezone(e.target.value)} />
                  </Card>

                  <Card>
                    <div className="card-title">AI Usage &amp; Monthly Guardrail</div>
                    <Input label="Monthly Budget Cap (USD)" type="number" min={5} step={5} value={budgetUsd} onChange={e => setBudgetUsd(e.target.value)} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5, color: 'var(--text-secondary)' }}>
                      <span>Month spend: <strong>${currentSpend.toFixed(4)}</strong></span>
                      <span>Minimum: $5.00 / month</span>
                    </div>
                  </Card>
                </>
              )}

              {section === 'general' && (
                <>
                  <Card>
                    <div className="card-title">Briefing Defaults</div>
                    <Select
                      label="Briefing Format"
                      value={briefingFormat}
                      onChange={e => {
                        const val = e.target.value as 'standard' | 'concise' | 'detailed';
                        setBriefingFormat(val);
                        void autoSaveUserSetting({ briefing_format_preference: val });
                      }}
                    >
                      <option value="concise">Concise — High-signal bullets</option>
                      <option value="standard">Standard — Balanced summary &amp; risk context</option>
                      <option value="detailed">Detailed — Deep executive dossier</option>
                    </Select>
                    <Select
                      label="Preparation Lead Time"
                      value={leadHours}
                      onChange={e => {
                        const hrs = Number(e.target.value);
                        setLeadHours(hrs);
                        void autoSaveUserSetting({ prep_lead_time_hours: hrs });
                      }}
                    >
                      <option value={1}>1 hour before meeting</option>
                      <option value={2}>2 hours before meeting</option>
                      <option value={4}>4 hours before meeting</option>
                      <option value={24}>24 hours before meeting</option>
                    </Select>
                  </Card>

                  <Card>
                    <div className="card-title">Intelligence Automation</div>
                    <div className="rows-stack">
                      <Row style={{ justifyContent: 'space-between', cursor: 'default' }}>
                        <div>
                          <strong>Auto-Enrich External Attendees</strong>
                          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Compile company context before first meetings</div>
                        </div>
                        <button type="button" className={`toggle-switch ${autoEnrich ? 'on' : ''}`} onClick={() => { const n = !autoEnrich; setAutoEnrich(n); void autoSavePreference('preparation_timing', 'auto_enrich_attendees', n); }}>
                          <span className="toggle-knob" />
                        </button>
                      </Row>
                      <Row style={{ justifyContent: 'space-between', cursor: 'default' }}>
                        <div>
                          <strong>Include Historical Memory Recall</strong>
                          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Surface prior unresolved commitments</div>
                        </div>
                        <button type="button" className={`toggle-switch ${includeMemoryContext ? 'on' : ''}`} onClick={() => { const n = !includeMemoryContext; setIncludeMemoryContext(n); void autoSavePreference('topic_priority', 'include_memory_context', n); }}>
                          <span className="toggle-knob" />
                        </button>
                      </Row>
                    </div>
                  </Card>
                </>
              )}

              {section === 'appearance' && (
                <Card>
                  <div className="card-title">Claymorphism Theme</div>
                  <div className="two-col">
                    <Button variant={state.theme === 'light' ? 'pressed' : 'secondary'} onClick={() => { dispatch({ type: 'SET_THEME', theme: 'light' }); toast('Saved', 'success', '✓'); }} style={{ height: 84 }}>
                      <SunIcon size={18} /> Light Clay {state.theme === 'light' ? '✓' : ''}
                    </Button>
                    <Button variant={state.theme === 'dark' ? 'pressed' : 'secondary'} onClick={() => { dispatch({ type: 'SET_THEME', theme: 'dark' }); toast('Saved', 'success', '✓'); }} style={{ height: 84 }}>
                      <MoonIcon size={18} /> Dark Clay {state.theme === 'dark' ? '✓' : ''}
                    </Button>
                  </div>
                </Card>
              )}

              {section === 'notifications' && (
                <Card>
                  <div className="card-title">Briefing &amp; Commitment Alerts</div>
                  <div className="rows-stack">
                    <Row style={{ justifyContent: 'space-between', cursor: 'default' }}>
                      <div>
                        <strong>Morning Briefing Digest</strong>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Daily executive summary of meetings and overdue reminders</div>
                      </div>
                      <button type="button" className={`toggle-switch ${morningDigest ? 'on' : ''}`} onClick={() => { const n = !morningDigest; setMorningDigest(n); void autoSavePreference('preparation_timing', 'notify_morning_digest', n); }}>
                        <span className="toggle-knob" />
                      </button>
                    </Row>
                  </div>

                  <Select
                    label="Preferred Digest Time"
                    value={digestWindow}
                    onChange={e => {
                      const val = e.target.value;
                      setDigestWindow(val);
                      void autoSavePreference('preparation_timing', 'digest_delivery_window', val);
                    }}
                  >
                    <option value="07:00">07:00 AM Local Time</option>
                    <option value="08:00">08:00 AM Local Time</option>
                    <option value="09:00">09:00 AM Local Time</option>
                    <option value="18:00">06:00 PM Evening Preview</option>
                  </Select>

                  <Input
                    label="Digest Delivery Email"
                    type="email"
                    value={digestRecipient}
                    placeholder={state.user?.email || 'you@example.com'}
                    onChange={e => {
                      const val = e.target.value;
                      setDigestRecipient(val);
                      if (val.trim()) localStorage.setItem('mpa_digest_recipient', val.trim());
                      else localStorage.removeItem('mpa_digest_recipient');
                    }}
                  />

                  <div>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={sendingDigest}
                      onClick={() => {
                        setSendingDigest(true);
                        toast('Sending Morning Briefing Digest…', 'info', '✉');
                        const target = digestRecipient.trim() || undefined;
                        briefingsApi
                          .sendDigest(target ? { recipient_email: target } : {})
                          .then(res => toast(`Digest sent via ${res.provider} to ${res.recipient}`, 'success', '✓'))
                          .catch(e => toast(e?.message || 'Digest failed', 'error', '✕'))
                          .finally(() => setSendingDigest(false));
                      }}
                    >
                      {sendingDigest ? 'Sending…' : '✉ Send Test Morning Digest Now'}
                    </Button>
                  </div>

                  <div className="rows-stack">
                    <Row style={{ justifyContent: 'space-between', cursor: 'default' }}>
                      <div>
                        <strong>Overdue Escalations</strong>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Highlight missed promises before meeting counterparty</div>
                      </div>
                      <button type="button" className={`toggle-switch ${deadlineAlerts ? 'on' : ''}`} onClick={() => { const n = !deadlineAlerts; setDeadlineAlerts(n); void autoSavePreference('topic_priority', 'notify_deadline_alerts', n); }}>
                        <span className="toggle-knob" />
                      </button>
                    </Row>
                    <Row style={{ justifyContent: 'space-between', cursor: 'default' }}>
                      <div>
                        <strong>Pre-Meeting Prep Ready Ping</strong>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Notify when dossier synthesis finishes</div>
                      </div>
                      <button type="button" className={`toggle-switch ${prepReadyNotice ? 'on' : ''}`} onClick={() => { const n = !prepReadyNotice; setPrepReadyNotice(n); void autoSavePreference('preparation_timing', 'notify_prep_ready', n); }}>
                        <span className="toggle-knob" />
                      </button>
                    </Row>
                  </div>
                </Card>
              )}

              {section === 'integrations' && (
                <Card>
                  <div className="card-header">
                    <div className="card-title">Connected Workspace &amp; Bots</div>
                    <Button variant="primary" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'integrations' })}>
                      Manage →
                    </Button>
                  </div>
                  <div className="rows-stack">
                    <Row style={{ justifyContent: 'space-between', cursor: 'default' }}>
                      <div>
                        <strong>Google Workspace</strong>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{googleConnected ? (googleEmail ?? 'Connected') : 'Not connected'}</div>
                      </div>
                      <span className={`badge ${googleConnected ? 'badge-ready' : 'badge-indigo'}`}>{googleConnected ? '✓ Connected' : 'Available'}</span>
                    </Row>
                    {meetingConnectors.map(mc => (
                      <Row key={mc.integration_type} style={{ justifyContent: 'space-between', cursor: 'default' }}>
                        <div>
                          <strong style={{ textTransform: 'capitalize' }}>{mc.integration_type.replace('_', ' ')}</strong>
                          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Mode: {mc.attendance_mode}</div>
                        </div>
                        <span className={`badge ${mc.health_status === 'healthy' ? 'badge-ready' : 'badge-warning'}`}>{mc.health_status}</span>
                      </Row>
                    ))}
                  </div>
                </Card>
              )}

              {section === 'security' && (
                <>
                  <Card>
                    <div className="card-title">API Endpoint &amp; Token</div>
                    <Input label="Backend API URL" value={apiUrl} onChange={e => setApiUrl(e.target.value)} />
                    <Input label="Active Bearer JWT" type="password" value={token} onChange={e => setTokenInput(e.target.value)} />
                  </Card>

                  <Card style={{ background: 'var(--danger-soft)' }}>
                    <div className="card-title" style={{ color: 'var(--danger)' }}>Danger Zone</div>
                    <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', cursor: 'default' }}>
                      <div>
                        <strong>Reset Local Session</strong>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Clears saved JWT token from this browser</div>
                      </div>
                      {!confirmClearCache ? (
                        <Button variant="danger" size="sm" onClick={() => setConfirmClearCache(true)}>Reset Session</Button>
                      ) : (
                        <div style={{ display: 'flex', gap: 8 }}>
                          <Button variant="danger" size="sm" onClick={handleClearLocalSession}>Confirm</Button>
                          <Button variant="ghost" size="sm" onClick={() => setConfirmClearCache(false)}>Cancel</Button>
                        </div>
                      )}
                    </Row>

                    <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                      <div style={{ flex: 1, minWidth: 200 }}>
                        <Input placeholder="Type DELETE to permanently erase account" value={confirmDeleteText} onChange={e => setConfirmDeleteText(e.target.value)} />
                      </div>
                      <Button variant="danger" loading={deletingAccount} disabled={confirmDeleteText.trim().toUpperCase() !== 'DELETE'} onClick={() => void handleDeleteAccount()}>
                        Delete Account Forever
                      </Button>
                    </div>
                  </Card>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {isDirty && (
        <div className="floating-bar">
          <strong>Unsaved changes</strong>
          <Button variant="ghost" size="sm" onClick={handleDiscard} disabled={savingText}>Discard</Button>
          <Button variant="primary" size="sm" loading={savingText} onClick={() => void handleSaveTextFields()}>Save</Button>
        </div>
      )}
    </div>
  );
}
