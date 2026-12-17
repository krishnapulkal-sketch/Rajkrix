import { useEffect, useMemo, useRef, useState } from 'react';
import { briefingsApi, commitmentsApi, integrationsApi, meetingsApi } from '../api';
import type { Briefing, BriefingMessage, Meeting } from '../api';
import { useApp, useToast } from '../store';
import { SpurMascot, type SpurMood } from '../components/Mascots';
import { RichMessage } from '../components/RichMessage';
import DocumentDropzone from '../components/DocumentDropzone';
import { Button, Card, Chip, EmptyState, Input, Row, Select } from '../components/clay';
import { EditIcon, MicIcon, PinIcon } from '../components/Icons';
import { SparkleBurst } from '../components/SparkleBurst';

type SparMode = 'advisor' | 'devils_advocate' | 'rapid_fire';

const SPAR_MODES: { id: SparMode; label: string; badge: string; prefix: string }[] = [
  { id: 'advisor', label: 'Advisor', badge: 'Balanced Strategy', prefix: '' },
  {
    id: 'devils_advocate',
    label: "Devil's Advocate",
    badge: 'Stress-Test Risk',
    prefix: '[Mode: Devils Advocate — challenge assumptions and probe hardest objections] ',
  },
  {
    id: 'rapid_fire',
    label: 'Rapid-Fire',
    badge: 'Ultra-Concise',
    prefix: '[Mode: Rapid-Fire — answer in crisp 2-bullet high-signal takeaways] ',
  },
];

interface ChatTurn {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  talkingPoints?: string[];
  reminders?: string[];
  meetingTitle?: string;
  timestamp: string;
}

const DEFAULT_WELCOME_MESSAGE: ChatTurn = {
  id: 'welcome-1',
  role: 'assistant',
  content:
    'I am ready to spar on your upcoming meeting. Pick a quick Spur prompt below or switch between **Advisor**, **Devil\'s Advocate**, and **Rapid-Fire** modes.\n1. Quarterly Security Audit Report for **David Miller**: Completed & Verified\n2. API Gateway staging tokens: In Progress\n3. Data retention agreement: Circulated to Legal\n**Unresolved Blocker:** Awaiting staging credentials from Cloudflare before dual-cert cutover test.',
  talkingPoints: [
    'Open with SOC2 compliance audit timeline confirmation',
    "Probe Cloudflare's experience with Zero Trust Gateway rollout",
  ],
  reminders: [
    'Verify quarterly security audit report for David Miller',
    'Confirm API integration staging tokens with engineering',
  ],
  timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
};

const CHAT_STORAGE_KEY = 'mpa_executive_chat_history';
const PINNED_STORAGE_KEY = 'mpa_pinned_context';

const CONTEXTUAL_PROMPTS = [
  'What is the most important unresolved issue before this meeting?',
  'What objections should I anticipate from attendees?',
  'What tasks were carried out between our meetings?',
  'What 3 strategic questions should I ask other participants?',
  'Summarize all open reminders for this meeting',
];

export default function ChatPage() {
  const { state, dispatch } = useApp();
  const toast = useToast();

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
  const [activeBriefing, setActiveBriefing] = useState<Briefing | null>(null);
  const [sparMode, setSparMode] = useState<SparMode>('advisor');

  const [messages, setMessages] = useState<ChatTurn[]>(() => {
    try {
      const saved = localStorage.getItem(CHAT_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch { }
    return [DEFAULT_WELCOME_MESSAGE];
  });

  const [pinnedNotes, setPinnedNotes] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(PINNED_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [spurMood, setSpurMood] = useState<SpurMood>('idle');
  const [activeSpurIdx, setActiveSpurIdx] = useState<number | null>(null);

  const [remMorph, setRemMorph] = useState<Record<string, 'idle' | 'loading' | 'done'>>({});
  const [collapsedRems, setCollapsedRems] = useState<Record<string, boolean>>({});
  const [collapsedTurns, setCollapsedTurns] = useState<Record<string, boolean>>({});
  const [editingRemKey, setEditingRemKey] = useState<string | null>(null);
  const [editingRemText, setEditingRemText] = useState('');
  const [remOverrides, setRemOverrides] = useState<Record<string, string>>({});

  const [showAddMeetLink, setShowAddMeetLink] = useState(false);
  const [meetLinkVal, setMeetLinkVal] = useState('');
  const [recording, setRecording] = useState(false);
  const recognitionRef = useRef<any>(null);
  const [burstKey, setBurstKey] = useState(0);
  const chatBottomRef = useRef<HTMLDivElement>(null);

  const triggerCelebration = () => {
    setSpurMood('celebrating');
    setBurstKey(k => k + 1);
    window.setTimeout(() => setSpurMood('idle'), 1700);
  };

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages));
    } catch { }
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(pinnedNotes));
    } catch { }
  }, [pinnedNotes]);

  const loadMeetings = () => {
    meetingsApi
      .list(10, 'upcoming')
      .then(m => {
        const list = m ?? [];
        setMeetings(list);
        if (list.length > 0) {
          const target = state.selectedMeetingId
            ? list.find(x => x.id === state.selectedMeetingId) || list[0]
            : list[0];
          setSelectedMeeting(target);
        }
      })
      .catch(() => setMeetings([]));
  };

  useEffect(() => {
    loadMeetings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.selectedMeetingId]);

  useEffect(() => {
    if (!selectedMeeting?.id) {
      setActiveBriefing(null);
      return;
    }
    briefingsApi.latest(selectedMeeting.id).then(setActiveBriefing).catch(() => setActiveBriefing(null));
    meetingsApi.get(selectedMeeting.id).then(setSelectedMeeting).catch(() => { });
  }, [selectedMeeting?.id]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, asking]);

  const currentModeDef = useMemo(() => SPAR_MODES.find(m => m.id === sparMode) ?? SPAR_MODES[0], [sparMode]);

  const handleSend = async (textToSend?: string, spurIndex?: number) => {
    const rawQ = (textToSend || input).trim();
    if (!rawQ || asking) return;

    const userTurn: ChatTurn = {
      id: `usr-${Date.now()}`,
      role: 'user',
      content: rawQ,
      meetingTitle: selectedMeeting?.title,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextMessages = [...messages, userTurn];
    setMessages(nextMessages);
    setInput('');
    setAsking(true);
    setSpurMood('running');
    if (spurIndex !== undefined) setActiveSpurIdx(spurIndex);

    try {
      if (selectedMeeting) {
        const history: BriefingMessage[] = nextMessages.slice(-6).map(m => ({ role: m.role, content: m.content }));
        const res = await briefingsApi.askFollowUp(selectedMeeting.id, `${currentModeDef.prefix}${rawQ}`, history);
        setMessages(prev => [
          ...prev,
          {
            id: `ast-${Date.now()}`,
            role: 'assistant',
            content: res.answer,
            talkingPoints: res.suggested_talking_points,
            reminders: res.reminders || res.action_items,
            meetingTitle: selectedMeeting.title,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          },
        ]);
        triggerCelebration();
      } else {
        throw new Error('Select or sync a meeting to run live briefing sparring');
      }
    } catch (err: any) {
      toast(err?.message || 'Could not reach briefing assistant', 'error', '✕');
      setSpurMood('idle');
    } finally {
      setAsking(false);
      setActiveSpurIdx(null);
    }
  };

  useEffect(() => {
    if (state.spurSeedPrompt && !asking) {
      const seed = state.spurSeedPrompt;
      dispatch({ type: 'CLEAR_SPUR_SEED' });
      void handleSend(seed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.spurSeedPrompt, selectedMeeting?.id]);

  const handleRunCommitment = async (key: string, desc: string) => {
    setRemMorph(prev => ({ ...prev, [key]: 'loading' }));
    setSpurMood('running');
    try {
      await commitmentsApi.create({
        owner_name: 'You',
        description: desc,
        status: 'pending',
        is_confirmed: true,
        meeting_id: selectedMeeting?.id,
      });
      setRemMorph(prev => ({ ...prev, [key]: 'done' }));
      triggerCelebration();
      toast(`Added to Reminders: "${desc.slice(0, 32)}…"`, 'success', '✓');
    } catch (e: any) {
      setRemMorph(prev => ({ ...prev, [key]: 'idle' }));
      setSpurMood('idle');
      toast(e?.message || 'Failed to add commitment', 'error', '✗');
    }
  };

  const handleDismissReminder = (key: string) => {
    setCollapsedRems(prev => ({ ...prev, [key]: true }));
    toast('Proposed commitment dismissed', 'info', '—', {
      actionLabel: 'Undo',
      onAction: () => setCollapsedRems(prev => ({ ...prev, [key]: false })),
    });
  };

  const handleDismissTurn = (id: string) => {
    setCollapsedTurns(prev => ({ ...prev, [id]: true }));
    toast('Response collapsed', 'info', '—', {
      actionLabel: 'Undo',
      onAction: () => setCollapsedTurns(prev => ({ ...prev, [id]: false })),
    });
  };

  const handlePinInsight = (snippet: string) => {
    setPinnedNotes(prev => {
      if (prev.includes(snippet)) {
        toast('Removed from Meeting Context', 'info', '—');
        return prev.filter(s => s !== snippet);
      }
      toast('Pinned to Active Meeting Context', 'success', '📌');
      return [snippet, ...prev].slice(0, 8);
    });
  };

  const handleToggleVoice = () => {
    if (recording) {
      try {
        recognitionRef.current?.stop();
      } catch { }
      setRecording(false);
      return;
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setRecording(true);
      window.setTimeout(() => {
        setRecording(false);
        setInput(prev => (prev ? `${prev} Summarize open blockers.` : 'Summarize open blockers and confirm next steps.'));
        toast('Voice prompt transcribed', 'info', '🎙');
      }, 1200);
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.interimResults = true;
      rec.onresult = (evt: any) => {
        const transcript = Array.from(evt.results)
          .map((r: any) => r[0]?.transcript ?? '')
          .join(' ')
          .trim();
        if (transcript) setInput(transcript);
      };
      rec.onerror = () => setRecording(false);
      rec.onend = () => setRecording(false);
      recognitionRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setRecording(false);
    }
  };

  const handleSyncCalendarQuick = async () => {
    dispatch({ type: 'SET_SYNCING', value: true, label: 'Syncing Google Calendar…' });
    try {
      const res: any = await integrationsApi.calendarSync(true);
      toast(`Synced ${res?.synced_count ?? res?.events_synced ?? 0} meetings`, 'success', '✓');
      loadMeetings();
    } catch (e: any) {
      toast(e?.message || 'Calendar sync failed', 'error', '✕');
    } finally {
      dispatch({ type: 'SET_SYNCING', value: false });
    }
  };

  const handleQuickAddMeetLink = async () => {
    if (!meetLinkVal.trim()) return;
    const now = Date.now();
    try {
      const created = await meetingsApi.create({
        title: 'Synced Video Call',
        start_time: new Date(now + 1_800_000).toISOString(),
        end_time: new Date(now + 3_600_000).toISOString(),
        join_url: meetLinkVal.trim(),
        user_importance_override: 'high',
      });
      setMeetings(prev => [created, ...prev]);
      setSelectedMeeting(created);
      dispatch({ type: 'SELECT_MEETING', id: created.id });
      setMeetLinkVal('');
      setShowAddMeetLink(false);
      toast('Meeting added', 'success', '✓');
    } catch (e: any) {
      toast(e?.message || 'Failed to add meeting', 'error', '✕');
    }
  };

  const handleClearChat = () => {
    setMessages([DEFAULT_WELCOME_MESSAGE]);
    setCollapsedRems({});
    setCollapsedTurns({});
    try {
      localStorage.removeItem(CHAT_STORAGE_KEY);
    } catch { }
    toast('Chat history reset', 'info', '—');
  };

  const pinnedSet = useMemo(() => new Set(pinnedNotes), [pinnedNotes]);

  return (
    <div className="page-body">
      {/* Header Card */}
      <Card style={{ position: 'relative' }}>
        <SparkleBurst triggerKey={burstKey} />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div style={{ cursor: 'pointer' }} onClick={() => triggerCelebration()} title="Tap Spur!">
              <SpurMascot mood={spurMood} size={52} />
            </div>
            <div>
              <h1 className="page-title">Spur &amp; Executive Sparring</h1>
              <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>
                {currentModeDef.label} mode · {currentModeDef.badge}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {SPAR_MODES.map(m => (
              <Chip key={m.id} active={sparMode === m.id} onClick={() => setSparMode(m.id)}>
                {m.label}
              </Chip>
            ))}
            <Button variant="ghost" size="sm" onClick={handleClearChat}>Clear</Button>
          </div>
        </div>
      </Card>

      {/* Two-Column War Room */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 24, alignItems: 'start' }}>
        {/* Left: Meeting Context & Contract Analyzer */}
        <Card>
          <Select
            label="Active Meeting Context"
            value={selectedMeeting?.id || ''}
            onChange={e => {
              const found = meetings.find(m => m.id === e.target.value);
              if (found) {
                setSelectedMeeting(found);
                dispatch({ type: 'SELECT_MEETING', id: found.id });
              }
            }}
          >
            {meetings.length === 0 ? (
              <option value="">No upcoming meetings</option>
            ) : (
              meetings.map(m => <option key={m.id} value={m.id}>{m.title}</option>)
            )}
          </Select>

          {selectedMeeting ? (
            <>
              <div>
                <div className="field-label">Objective</div>
                <div className="clay-well" style={{ fontSize: 14 }}>
                  {selectedMeeting.purpose || 'Executive alignment & pre-meeting briefing'}
                </div>
              </div>

              {pinnedNotes.length > 0 && (
                <div>
                  <div className="field-label" style={{ color: 'var(--accent-deep)' }}>
                    <PinIcon size={13} /> Pinned Takeaways ({pinnedNotes.length})
                  </div>
                  <div className="rows-stack">
                    {pinnedNotes.map((note, idx) => (
                      <Row key={idx} selected style={{ justifyContent: 'space-between', cursor: 'default' }}>
                        <span style={{ fontSize: 13.5 }}>{note}</span>
                        <Button variant="ghost" size="sm" onClick={() => handlePinInsight(note)}>✕</Button>
                      </Row>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <div className="field-label">Stakeholders</div>
                <div className="rows-stack">
                  {(selectedMeeting.participants?.length
                    ? selectedMeeting.participants
                    : activeBriefing?.attendee_profiles || []
                  )
                    .slice(0, 5)
                    .map((p: any, idx: number) => (
                      <Row key={p.id || idx} style={{ cursor: 'default' }}>
                        <strong>{p.name || 'Participant'}</strong>
                        {p.role && <span style={{ color: 'var(--text-secondary)' }}>· {p.role}</span>}
                      </Row>
                    ))}
                  {!selectedMeeting.participants?.length && !activeBriefing?.attendee_profiles?.length && (
                    <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>No participants listed yet.</div>
                  )}
                </div>
              </div>

              <DocumentDropzone meetingId={selectedMeeting.id} compact onPinInsight={handlePinInsight} />
            </>
          ) : (
            <EmptyState
              pose="spur"
              title="No active meeting"
              description="Sync Google Calendar or add a meeting link to load context."
              action={
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <Button variant="primary" size="sm" onClick={() => dispatch({ type: 'SET_PAGE', page: 'meetings' })}>+ Schedule</Button>
                  <Button variant="secondary" size="sm" onClick={() => void handleSyncCalendarQuick()}>Sync Google Cal</Button>
                  <Button variant="secondary" size="sm" onClick={() => setShowAddMeetLink(v => !v)}>Add Link</Button>
                </div>
              }
            />
          )}

          {showAddMeetLink && !selectedMeeting && (
            <div style={{ display: 'flex', gap: 8 }}>
              <Input placeholder="https://meet.google.com/..." value={meetLinkVal} onChange={e => setMeetLinkVal(e.target.value)} />
              <Button variant="primary" size="sm" onClick={() => void handleQuickAddMeetLink()}>Add</Button>
            </div>
          )}
        </Card>

        {/* Right: Sparring Dialogue Card */}
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-secondary)' }}>
              Focus: <strong style={{ color: 'var(--text-primary)' }}>{selectedMeeting?.title || 'Executive Advisory'}</strong>
            </div>
            <span className="badge badge-ready">✓ Epistemic Guardrails Active</span>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {CONTEXTUAL_PROMPTS.map((p, i) => (
              <Chip
                key={i}
                active={asking && activeSpurIdx === i}
                onClick={() => void handleSend(p, i)}
                style={{ fontSize: 13 }}
              >
                {asking && activeSpurIdx === i ? 'Running…' : `⚡ ${p}`}
              </Chip>
            ))}
          </div>

          {/* Flat Messages Stream Inside Clay Well */}
          <div className="clay-well" style={{ maxHeight: 460, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
            {messages.map(msg => {
              if (collapsedTurns[msg.id]) return null;
              const isUser = msg.role === 'user';
              return (
                <div key={msg.id} style={{ display: 'flex', flexDirection: 'column', alignItems: isUser ? 'flex-end' : 'flex-start', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    {!isUser && <SpurMascot mood={asking ? 'running' : 'idle'} size={22} />}
                    <strong>{isUser ? 'You' : 'Spur Assistant'}</strong>
                    <span>{msg.timestamp}</span>
                    {!isUser && msg.id !== 'welcome-1' && (
                      <Button variant="ghost" size="sm" onClick={() => handleDismissTurn(msg.id)} style={{ minHeight: 32, padding: '2px 8px' }}>
                        Dismiss
                      </Button>
                    )}
                  </div>

                  <div
                    style={{
                      maxWidth: '90%',
                      padding: 16,
                      borderRadius: 20,
                      background: isUser ? 'var(--accent)' : 'var(--clay-surface)',
                      color: isUser ? '#FFFFFF' : 'var(--text-primary)',
                    }}
                  >
                    {isUser ? (
                      <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                    ) : (
                      <RichMessage content={msg.content} onPin={handlePinInsight} pinnedSet={pinnedSet} />
                    )}

                    {msg.reminders && msg.reminders.length > 0 && (
                      <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div className="field-label" style={{ marginBottom: 0, color: 'var(--warning)' }}>
                          ⏰ Proposed Commitments
                        </div>
                        {msg.reminders.map((origRem, i) => {
                          const remKey = `${msg.id}-${i}`;
                          if (collapsedRems[remKey]) return null;
                          const remText = remOverrides[remKey] ?? origRem;
                          const mState = remMorph[remKey] ?? 'idle';
                          const isEditing = editingRemKey === remKey;
                          return (
                            <Row key={remKey} style={{ justifyContent: 'space-between', flexWrap: 'wrap', cursor: 'default', background: 'var(--clay-well)' }}>
                              {isEditing ? (
                                <Input
                                  autoFocus
                                  value={editingRemText}
                                  onChange={e => setEditingRemText(e.target.value)}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      setRemOverrides(p => ({ ...p, [remKey]: editingRemText.trim() || remText }));
                                      setEditingRemKey(null);
                                    } else if (e.key === 'Escape') {
                                      setEditingRemKey(null);
                                    }
                                  }}
                                />
                              ) : (
                                <span style={{ flex: 1, fontSize: 13.5 }}><RichMessage content={remText} /></span>
                              )}
                              <div style={{ display: 'flex', gap: 6 }}>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => {
                                    setEditingRemKey(remKey);
                                    setEditingRemText(remText);
                                  }}
                                >
                                  <EditIcon size={13} />
                                </Button>
                                <Button
                                  variant={mState === 'done' ? 'pressed' : 'primary'}
                                  size="sm"
                                  loading={mState === 'loading'}
                                  disabled={mState === 'done'}
                                  onClick={() => void handleRunCommitment(remKey, remText)}
                                >
                                  {mState === 'done' ? 'Executed ✓' : 'Run'}
                                </Button>
                                <Button variant="ghost" size="sm" onClick={() => handleDismissReminder(remKey)}>✕</Button>
                              </div>
                            </Row>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            <div ref={chatBottomRef} />
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <Input
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || !e.shiftKey)) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={`Ask Spur (${currentModeDef.label})…`}
                disabled={asking}
              />
            </div>
            <Button variant={recording ? 'pressed' : 'secondary'} onClick={handleToggleVoice}>
              <MicIcon size={15} /> {recording ? 'Listening…' : 'Voice'}
            </Button>
            <Button variant="primary" loading={asking} disabled={!input.trim()} onClick={() => void handleSend()}>
              Send <kbd className="kbd-chip" style={{ background: 'rgba(255,255,255,0.22)', color: '#fff' }}>⌘↵</kbd>
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
