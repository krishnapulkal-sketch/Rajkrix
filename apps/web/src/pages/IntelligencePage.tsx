import { useState } from 'react';
import { integrationsApi } from '../api';
import { useToast } from '../store';
import { Button, Card, EmptyState, Input, Row } from '../components/clay';

export default function IntelligencePage() {
  const toast = useToast();
  const [recon, setRecon] = useState<any>(null);
  const [domains, setDomains] = useState('cloudflare.com');
  const [attendees, setAttendees] = useState('David Miller');
  const [meetingTitle, setMeetingTitle] = useState('Enterprise Cloud Security Review');
  const [running, setRunning] = useState(false);
  const [confirmed, setConfirmed] = useState<Set<string>>(new Set());
  const [memoryQuery, setMemoryQuery] = useState('security audit commitments');
  const [memories, setMemories] = useState<any[]>([]);
  const [queryingMemory, setQueryingMemory] = useState(false);

  const handleRunRecon = async () => {
    setRunning(true);
    try {
      const res = await integrationsApi.runRecon({
        meeting_title: meetingTitle,
        attendee_names: attendees.split(',').map(s => s.trim()).filter(Boolean),
        company_domains: domains.split(',').map(s => s.trim()).filter(Boolean),
      });
      setRecon(res);
      toast('Reconnaissance complete — confirm fields before relying on them', 'info', '◈');
    } catch (e: any) {
      toast(e?.message || 'OpenClaw reconnaissance failed', 'error', '✗');
    } finally {
      setRunning(false);
    }
  };

  const handleQueryMemory = async () => {
    if (!memoryQuery.trim()) return;
    setQueryingMemory(true);
    try {
      const res = await integrationsApi.recallMemory(memoryQuery.trim());
      setMemories(res.memories ?? []);
      if (!res.enabled) {
        toast('Hindsight memory is disabled on the server', 'info', '◉');
      } else {
        toast(`Retrieved ${res.memories?.length ?? 0} memory items`, 'success', '◉');
      }
    } catch (e: any) {
      toast(e?.message || 'Memory recall failed', 'error', '✗');
    } finally {
      setQueryingMemory(false);
    }
  };

  return (
    <div className="page-body">
      <div>
        <h1 className="page-title">Deep Intelligence</h1>
        <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 6 }}>
          OpenClaw company reconnaissance · Hindsight long-term memory
        </div>
      </div>

      <Card style={{ background: 'var(--accent-soft)' }}>
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
          <span style={{ fontSize: 20 }}>◈</span>
          <div>
            <div className="card-title">Epistemic Boundary Enforced</div>
            <div style={{ fontSize: 14, color: 'var(--text-primary)', marginTop: 4 }}>
              All research starts as <span className="badge badge-warning">unverified_assumption</span> until explicitly confirmed by you.
            </div>
          </div>
        </div>
      </Card>

      <div className="two-col">
        <Card>
          <div className="card-title">◈ OpenClaw Reconnaissance</div>
          <Input label="Meeting Title" value={meetingTitle} onChange={e => setMeetingTitle(e.target.value)} />
          <Input label="Attendee Names (comma-separated)" value={attendees} onChange={e => setAttendees(e.target.value)} placeholder="Sarah Jenkins, David Miller" />
          <Input label="Company Domains" value={domains} onChange={e => setDomains(e.target.value)} placeholder="cloudflare.com" />
          <Button variant="primary" loading={running} onClick={handleRunRecon}>
            ◈ Run OpenClaw Recon
          </Button>
        </Card>

        <Card>
          <div className="card-title">◉ Hindsight Memory</div>
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <Input label="Query Contextual Memory" value={memoryQuery} onChange={e => setMemoryQuery(e.target.value)} placeholder="Search cross-meeting memories…" />
            </div>
            <Button variant="secondary" loading={queryingMemory} onClick={handleQueryMemory}>
              Query →
            </Button>
          </div>

          {memories.length > 0 ? (
            <div className="rows-stack">
              {memories.map((item: any, i: number) => (
                <Row key={i} style={{ flexDirection: 'column', alignItems: 'flex-start', cursor: 'default' }}>
                  <div>{item.text || item.content || JSON.stringify(item)}</div>
                  <span className="badge badge-indigo">◇ Recalled Memory</span>
                </Row>
              ))}
            </div>
          ) : (
            <EmptyState pose="integrations" title="No memories loaded" description="Run a Hindsight query above to recall cross-meeting insights." />
          )}
        </Card>
      </div>

      {recon && (
        <Card>
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className="card-title">Reconnaissance Results</div>
              <span className="badge badge-warning">unverified_assumption</span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button variant="secondary" size="sm" onClick={() => { setConfirmed(new Set(['company_domain', 'company_company_name', 'company_industry'])); toast('Core fields confirmed', 'success', '✓'); }}>
                ✓ Confirm Core Fields
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setRecon(null)}>Discard</Button>
            </div>
          </div>

          <div className="two-col">
            <div>
              <div className="field-label">Company Intelligence</div>
              <div className="rows-stack">
                {Object.entries(recon.company_intelligence || {})
                  .filter(([k]) => !['key_products', 'recent_news', '_mock'].includes(k))
                  .map(([key, val]) => {
                    const fkey = `company_${key}`;
                    const isConf = confirmed.has(fkey);
                    return (
                      <Row key={key} style={{ justifyContent: 'space-between', cursor: 'default' }}>
                        <div>
                          <div style={{ fontSize: 12, color: 'var(--text-secondary)', textTransform: 'capitalize' }}>{key.replace(/_/g, ' ')}</div>
                          <strong>{String(val ?? '—')}</strong>
                        </div>
                        {isConf ? (
                          <span className="badge badge-ready">✓ Confirmed</span>
                        ) : (
                          <Button variant="ghost" size="sm" onClick={() => setConfirmed(prev => new Set([...prev, fkey]))}>
                            Confirm
                          </Button>
                        )}
                      </Row>
                    );
                  })}
              </div>
            </div>

            <div>
              <div className="field-label">Attendee Intelligence</div>
              <div className="rows-stack">
                {(recon.attendee_recon || []).map((a: any, i: number) => (
                  <Row key={i} style={{ flexDirection: 'column', alignItems: 'flex-start', cursor: 'default' }}>
                    <strong>{a.name}</strong>
                    {a.title && <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>{a.title}</div>}
                    {(a.recent_activity || []).map((act: string, j: number) => (
                      <div key={j} style={{ fontSize: 13, color: 'var(--text-secondary)' }}>› {act}</div>
                    ))}
                  </Row>
                ))}
              </div>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
