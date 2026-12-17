import { useEffect, useMemo, useRef, useState } from 'react';
import {
  briefingsApi,
  commitmentsApi,
  contactsApi,
  integrationsApi,
  meetingsApi,
  type Briefing,
  type Commitment,
  type Contact,
  type LiveRiffResult,
  type Meeting,
  type OutcomeAnalysisResult,
} from '../api';
import { useApp, useToast } from '../store';
import FollowUpEmailDrawer from '../components/FollowUpEmailDrawer';
import { Button, Card, Chip, EmptyState, Input, Row, Select, Textarea } from '../components/clay';
import {
  AlertTriangleIcon,
  ClockIcon,
  MailIcon,
  MicIcon,
  PinIcon,
  RadioIcon,
  SendIcon,
  SparklesIcon,
  VolumeIcon,
  ZapIcon,
} from '../components/Icons';

type RiffMode = 'riff' | 'brainstorm' | 'fact_check' | 'devils_advocate';
type RightTab = 'notes' | 'agenda';

interface RiffEntry {
  id: string;
  role: 'user' | 'assistant';
  mode: string;
  text: string;
  result?: LiveRiffResult;
  timestamp: string;
}

const RIFF_MODES: { id: RiffMode; label: string; hint: string }[] = [
  { id: 'riff', label: '🤝 Riff Partner', hint: 'Bounce ideas & get live phrasing' },
  { id: 'brainstorm', label: '💡 Brainstorm', hint: '3 rapid creative trade-offs' },
  { id: 'fact_check', label: '🔍 Fact-Check', hint: 'Check against docs & promises' },
  { id: 'devils_advocate', label: "⚖️ Devil's Advocate", hint: 'Stress-test before speaking' },
];

const QUICK_STARTERS: { label: string; mode: RiffMode; prompt: string }[] = [
  {
    label: '💰 Counter discount ask',
    mode: 'riff',
    prompt: 'They are pushing for a 20% discount. What non-price concession should I counter with?',
  },
  {
    label: '🔍 Fact-check promises',
    mode: 'fact_check',
    prompt: 'Verify what timelines, numbers, and open commitments we actually promised before I commit aloud.',
  },
  {
    label: '💡 3 angles to unstick',
    mode: 'brainstorm',
    prompt: 'Give me 3 creative trade-offs to unstick legal/procurement delays without cutting scope.',
  },
];

export default function LiveCallPage() {
  const { state, dispatch } = useApp();
  const toast = useToast();

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [selectedId, setSelectedId] = useState<string>(state.selectedMeetingId || '');
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);

  const [running, setRunning] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const [rightTab, setRightTab] = useState<RightTab>('notes');

  const [checkedAgenda, setCheckedAgenda] = useState<Record<number, boolean>>({});
  const [pinnedTakeaways, setPinnedTakeaways] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('mpa_pinned_context');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Microphone & Whisper Audio State
  const [micActive, setMicActive] = useState(false);
  const [whisperRecording, setWhisperRecording] = useState(false);
  const [transcribingClip, setTranscribingClip] = useState(false);
  const [micLevels, setMicLevels] = useState<number[]>([14, 22, 16, 26, 18, 22, 14, 12]);
  const [liveInterim, setLiveInterim] = useState('');
  const [autoNudge, setAutoNudge] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(false);

  const recognitionRef = useRef<any>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafLevelRef = useRef<number>(0);
  const lastNudgeAtRef = useRef<number>(0);

  // Riff Co-Pilot State
  const [riffMode, setRiffMode] = useState<RiffMode>('riff');
  const [riffInput, setRiffInput] = useState('');
  const [riffLoading, setRiffLoading] = useState(false);
  const [riffStream, setRiffStream] = useState<RiffEntry[]>([]);
  const [whisperCue, setWhisperCue] = useState<string | null>(null);

  // OpenClaw Live Bot State
  const [openClawSession, setOpenClawSession] = useState<any>(null);
  const [openClawBusy, setOpenClawBusy] = useState(false);

  // Scratchpad & Follow-up Drawer
  const [scratchpad, setScratchpad] = useState('');
  const [endingCall, setEndingCall] = useState(false);
  const [outcomeResult, setOutcomeResult] = useState<OutcomeAnalysisResult | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    Promise.allSettled([meetingsApi.list(20), commitmentsApi.list(), contactsApi.list()]).then(
      ([mRes, cRes, ctRes]) => {
        if (mRes.status === 'fulfilled') {
          const list = mRes.value ?? [];
          setMeetings(list);
          if (!selectedId && list.length > 0) {
            setSelectedId(state.selectedMeetingId || list[0].id);
          }
        }
        if (cRes.status === 'fulfilled') setCommitments(cRes.value ?? []);
        if (ctRes.status === 'fulfilled') setContacts(ctRes.value ?? []);
      }
    );
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    dispatch({ type: 'SELECT_MEETING', id: selectedId });
    briefingsApi.latest(selectedId).then(setBriefing).catch(() => setBriefing(null));
    integrationsApi.attendanceStatus(selectedId).then(setOpenClawSession).catch(() => setOpenClawSession(null));
  }, [selectedId, dispatch]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setSeconds(s => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => {
    return () => stopAllAudio();
  }, []);

  const stopAllAudio = () => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    if (rafLevelRef.current) {
      cancelAnimationFrame(rafLevelRef.current);
      rafLevelRef.current = 0;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(t => t.stop());
      mediaStreamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicActive(false);
    setLiveInterim('');
    setMicLevels([14, 20, 16, 22, 18, 16, 14, 12]);
  };

  const speakText = (text: string) => {
    if (!voiceReplyEnabled || !('speechSynthesis' in window) || !text) return;
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.rate = 1.06;
      window.speechSynthesis.speak(utt);
    } catch {}
  };

  const formatTimer = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const startMicVisualizer = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 32;
      src.connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(buf);
        const bars = Array.from({ length: 8 }, (_, idx) => {
          const val = buf[idx % buf.length] || 0;
          return Math.max(16, Math.min(100, Math.round((val / 255) * 100)));
        });
        setMicLevels(bars);
        rafLevelRef.current = requestAnimationFrame(tick);
      };
      rafLevelRef.current = requestAnimationFrame(tick);
      return true;
    } catch (err: any) {
      toast(err?.message || 'Microphone access denied by browser', 'error', '✕');
      return false;
    }
  };

  const toggleLiveMic = async () => {
    if (micActive) {
      stopAllAudio();
      toast('Microphone paused', 'info', '🎙');
      return;
    }

    const micOk = await startMicVisualizer();
    if (!micOk) return;

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setMicActive(true);
      toast('Mic active — use Groq Whisper Clip to capture speech', 'info', '🎙');
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'en-US';
      rec.continuous = true;
      rec.interimResults = true;
      rec.onresult = (evt: any) => {
        let interim = '';
        let finalChunk = '';
        for (let i = evt.resultIndex; i < evt.results.length; i++) {
          const txt = evt.results[i][0]?.transcript || '';
          if (evt.results[i].isFinal) finalChunk += `${txt.trim()} `;
          else interim += txt;
        }
        setLiveInterim(interim);
        if (finalChunk.trim()) {
          const cleaned = finalChunk.trim();
          const stamp = formatTimer(seconds);
          setScratchpad(prev => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}[${stamp} Mic]: ${cleaned}`);
          if (
            autoNudge &&
            selectedId &&
            Date.now() - lastNudgeAtRef.current > 10000 &&
            (cleaned.includes('?') || /price|discount|budget|delay|legal|risk|contract|deadline/i.test(cleaned))
          ) {
            lastNudgeAtRef.current = Date.now();
            void triggerAutoNudge(cleaned);
          }
        }
      };
      rec.onend = () => {
        if (recognitionRef.current && mediaStreamRef.current) {
          try {
            rec.start();
          } catch {}
        }
      };
      recognitionRef.current = rec;
      rec.start();
      setMicActive(true);
      toast('Live microphone active', 'success', '🎙');
    } catch {
      setMicActive(true);
    }
  };

  const toggleWhisperSnippet = async () => {
    if (!selectedId) {
      toast('Select a meeting first', 'error', '!');
      return;
    }
    if (whisperRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setWhisperRecording(false);
      return;
    }
    try {
      const stream = mediaStreamRef.current || (await navigator.mediaDevices.getUserMedia({ audio: true }));
      if (!mediaStreamRef.current) mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = evt => {
        if (evt.data.size > 0) audioChunksRef.current.push(evt.data);
      };
      recorder.onstop = async () => {
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 200) return;
        setTranscribingClip(true);
        try {
          const res = await meetingsApi.transcribeAudio(selectedId, blob, 'live_snippet.webm');
          if (res.text) {
            setScratchpad(prev => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}[Whisper]: ${res.text}`);
            setRiffInput(res.text);
            toast('Groq Whisper transcribed — ready to riff!', 'success', '🎙');
          }
        } catch (e: any) {
          toast(e?.message || 'Transcription failed', 'error', '✕');
        } finally {
          setTranscribingClip(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setWhisperRecording(true);
      toast('Recording audio clip for Groq Whisper… Click again to finish', 'info', '🔴');
    } catch (e: any) {
      toast(e?.message || 'Microphone permission denied', 'error', '✕');
    }
  };

  const triggerAutoNudge = async (spokenText: string) => {
    if (!selectedId) return;
    try {
      const res = await meetingsApi.liveRiff(selectedId, {
        utterance: spokenText,
        mode: 'nudge',
        transcript_context: scratchpad,
        pinned_takeaways: pinnedTakeaways,
      });
      if (res.riff_reply) {
        setWhisperCue(res.riff_reply);
        speakText(res.riff_reply);
      }
    } catch {}
  };

  const sendRiff = async (customPrompt?: string, overrideMode?: RiffMode) => {
    const query = (customPrompt ?? riffInput).trim();
    const activeMode = overrideMode || riffMode;
    if (!query || !selectedId) return;

    if (!customPrompt) setRiffInput('');
    setRiffStream(prev => [
      ...prev,
      {
        id: `u_${Date.now()}`,
        role: 'user',
        mode: activeMode,
        text: query,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    setRiffLoading(true);
    try {
      const hist = riffStream.slice(-6).map(item => ({ role: item.role, content: item.text }));
      const res = await meetingsApi.liveRiff(selectedId, {
        utterance: query,
        mode: activeMode,
        transcript_context: scratchpad,
        pinned_takeaways: pinnedTakeaways,
        history: hist,
      });
      setRiffStream(prev => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          mode: activeMode,
          text: res.riff_reply,
          result: res,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
      speakText(res.riff_reply);
    } catch (e: any) {
      toast(e?.message || 'Live Co-Pilot riff failed', 'error', '✕');
    } finally {
      setRiffLoading(false);
    }
  };

  const handleDispatchOpenClaw = async () => {
    if (!selectedId) return;
    setOpenClawBusy(true);
    try {
      const res = await integrationsApi.requestAttendance(selectedId, {
        transcript_capture: true,
        consent_verified: true,
      });
      setOpenClawSession(res);
      toast(`OpenClaw bot dispatched (${res.status})`, 'success', '🤖');
    } catch (e: any) {
      toast(e?.message || 'OpenClaw attendance failed', 'error', '✕');
    } finally {
      setOpenClawBusy(false);
    }
  };

  const handleSyncOpenClawTranscript = async () => {
    if (!selectedId) return;
    setOpenClawBusy(true);
    try {
      const res = await integrationsApi.syncAttendance(selectedId, true);
      setOpenClawSession((prev: any) => ({ ...(prev || {}), ...res }));
      if (res.ingested_transcript?.content) {
        setScratchpad(prev =>
          prev
            ? `${prev}\n\n[OpenClaw Transcript]:\n${res.ingested_transcript.content}`
            : `[OpenClaw Transcript]:\n${res.ingested_transcript.content}`
        );
        toast('OpenClaw transcript loaded into notes', 'success', '✓');
      } else {
        toast(`OpenClaw status: ${res.status}`, 'info', '🤖');
      }
    } catch (e: any) {
      toast(e?.message || 'OpenClaw sync failed', 'error', '✕');
    } finally {
      setOpenClawBusy(false);
    }
  };

  const activeMeeting = useMemo(() => meetings.find(m => m.id === selectedId) || null, [meetings, selectedId]);

  const agendaItems = useMemo(() => {
    const items: string[] = [];
    (briefing?.strategic_priorities ?? []).forEach((p: any) => {
      items.push(typeof p === 'string' ? p : p.title || p.question || JSON.stringify(p));
    });
    (briefing?.talking_points ?? []).forEach((tp: any) => {
      items.push(typeof tp === 'string' ? tp : tp.point || tp.topic || JSON.stringify(tp));
    });
    if (items.length === 0) {
      items.push(
        'Align on decision owners & Q-target deadline',
        'Resolve open security / budget blockers',
        'Confirm deliverables and follow-up date'
      );
    }
    return items.slice(0, 6);
  }, [briefing]);

  const counterpartyLeverage = useMemo(() => {
    const open = commitments.filter(c => c.status === 'pending' || c.status === 'in_progress');
    const youOwe = open.filter(c => {
      const o = (c.owner_name || '').toLowerCase();
      return !o || o === 'me' || o === 'executive' || o.includes('demo') || o.includes((state.user?.full_name || '___').toLowerCase());
    });
    const theyOwe = open.filter(c => !youOwe.includes(c));
    return { youOwe, theyOwe };
  }, [commitments, state.user?.full_name]);

  const pinPhrase = (text: string) => {
    const next = pinnedTakeaways.includes(text) ? pinnedTakeaways : [text, ...pinnedTakeaways].slice(0, 10);
    setPinnedTakeaways(next);
    try {
      localStorage.setItem('mpa_pinned_context', JSON.stringify(next));
    } catch {}
    toast('Pinned to call takeaways', 'success', '📌');
  };

  const handleEndCallAndAnalyze = async () => {
    if (!selectedId) return;
    const cleanNotes = scratchpad.trim();
    if (cleanNotes.length < 10) {
      toast('Add at least 10 characters in notes or via mic before ending call', 'error', '!');
      return;
    }
    stopAllAudio();
    setEndingCall(true);
    setRunning(false);
    try {
      const result = await meetingsApi.analyzeOutcome(selectedId, cleanNotes);
      setOutcomeResult(result);
      toast(`Extracted ${result.commitments.length} commitments & drafted email`, 'success', '✓');
      setDrawerOpen(true);
    } catch (e: any) {
      toast(e?.message || 'Outcome analysis failed', 'error', '✕');
    } finally {
      setEndingCall(false);
    }
  };

  if (meetings.length === 0) {
    return (
      <div className="page-body">
        <Card>
          <EmptyState
            pose="spur"
            title="No call selected yet"
            description="Create a meeting or sync Google Calendar to use Live Call Co-Pilot."
            action={
              <Button variant="primary" onClick={() => dispatch({ type: 'SET_PAGE', page: 'meetings' })}>
                + Schedule Meeting
              </Button>
            }
          />
        </Card>
      </div>
    );
  }

  return (
    <div className="page-body">
      {/* Calm Distraction-Free Call Bar */}
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', flex: 1 }}>
            <span className={`badge ${running ? 'badge-danger' : 'badge-indigo'}`} style={{ fontSize: 13.5, padding: '8px 14px' }}>
              <RadioIcon size={14} /> {running ? 'LIVE' : 'PAUSED'} · {formatTimer(seconds)}
            </span>

            <div style={{ minWidth: 240, flex: 1, maxWidth: 360 }}>
              <Select value={selectedId} onChange={e => setSelectedId(e.target.value)} aria-label="Active call meeting">
                {meetings.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.title} ({new Date(m.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Button variant="secondary" size="sm" onClick={() => setRunning(r => !r)}>
              <ClockIcon size={15} /> {running ? 'Pause Timer' : 'Resume Timer'}
            </Button>

            <Button
              variant="secondary"
              size="sm"
              loading={openClawBusy}
              disabled={!activeMeeting?.join_url}
              onClick={handleDispatchOpenClaw}
            >
              🤖 {openClawSession?.status && openClawSession.status !== 'no_session' ? `OpenClaw: ${openClawSession.status}` : 'Join via OpenClaw'}
            </Button>

            {openClawSession?.provider_session_id && openClawSession.status !== 'completed' && (
              <Button variant="secondary" size="sm" loading={openClawBusy} onClick={handleSyncOpenClawTranscript}>
                ⬇ Pull Transcript
              </Button>
            )}

            <Button variant="primary" loading={endingCall} onClick={handleEndCallAndAnalyze}>
              <SparklesIcon size={15} /> End Call &amp; Extract
            </Button>
          </div>
        </div>

        {/* Calm Pressed-Style Microphone Studio */}
        <div className="clay-well" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <Button
              variant={micActive ? 'pressed' : 'secondary'}
              onClick={toggleLiveMic}
              style={{ minHeight: 52, padding: '12px 24px', fontSize: 15.5 }}
            >
              <MicIcon size={18} />
              {micActive ? 'Listening Live (Tap to Pause)' : 'Tap to Enable Live Mic'}
            </Button>

            <Button
              variant={whisperRecording ? 'pressed' : 'secondary'}
              loading={transcribingClip}
              onClick={toggleWhisperSnippet}
              style={{ minHeight: 52 }}
            >
              <RadioIcon size={16} />
              {whisperRecording ? 'Stop & Transcribe Clip' : 'Groq Whisper Clip'}
            </Button>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 28, padding: '0 8px' }} aria-label="Microphone levels">
              {micLevels.map((lvl, idx) => (
                <span
                  key={idx}
                  style={{
                    width: 4,
                    height: `${Math.max(20, Math.min(100, lvl))}%`,
                    borderRadius: 99,
                    background: micActive || whisperRecording ? 'var(--accent)' : 'var(--border-strong)',
                    transition: 'height 80ms linear',
                  }}
                />
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 700, fontSize: 13.5 }}>
              <input type="checkbox" checked={autoNudge} onChange={e => setAutoNudge(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--accent)' }} />
              <ZapIcon size={14} /> Auto-Nudges
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 700, fontSize: 13.5 }}>
              <input type="checkbox" checked={voiceReplyEnabled} onChange={e => setVoiceReplyEnabled(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--accent)' }} />
              <VolumeIcon size={14} /> Speak Replies
            </label>
          </div>
        </div>

        {liveInterim && (
          <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--accent-deep)' }}>
            🎙 “{liveInterim}”
          </div>
        )}
      </Card>

      {whisperCue && (
        <div className="callout-amber" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <ZapIcon size={18} />
            <div style={{ fontSize: 15 }}>
              <strong>Whisper Cue:</strong> {whisperCue}
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setWhisperCue(null)}>✕</Button>
        </div>
      )}

      {/* Calm 2-Column Live Cockpit */}
      <div className="two-col">
        {/* Left: Interactive Riff Co-Pilot */}
        <Card style={{ minHeight: 540 }}>
          <div className="card-header">
            <div>
              <div className="card-title">Interactive Riff Co-Pilot</div>
              <div className="card-sub" style={{ marginBottom: 0 }}>
                {RIFF_MODES.find(m => m.id === riffMode)?.hint}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {RIFF_MODES.map(m => (
              <Chip key={m.id} active={riffMode === m.id} onClick={() => setRiffMode(m.id)}>
                {m.label}
              </Chip>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {QUICK_STARTERS.map(q => (
              <Chip
                key={q.label}
                onClick={() => {
                  setRiffMode(q.mode);
                  void sendRiff(q.prompt, q.mode);
                }}
              >
                {q.label}
              </Chip>
            ))}
          </div>

          <div className="clay-well" style={{ flex: 1, minHeight: 260, maxHeight: 400, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {riffStream.length === 0 ? (
              <div style={{ padding: 12, fontSize: 15, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
                Speak into your mic or bounce any thought below (for example: <em>“They want 20% off if they commit for 2 years — what should I trade?”</em>). I will reply with sharp phrasing you can say aloud immediately.
              </div>
            ) : (
              riffStream.map(entry => (
                <Row
                  key={entry.id}
                  selected={entry.role === 'user'}
                  style={{
                    flexDirection: 'column',
                    alignItems: 'stretch',
                    cursor: 'default',
                    background: entry.role === 'user' ? 'var(--accent-soft)' : 'var(--clay-surface)',
                    padding: 16,
                  }}
                >
                  {entry.role === 'user' ? (
                    <>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-deep)' }}>
                        You · {entry.timestamp}
                      </div>
                      <div style={{ fontSize: 15, fontWeight: 600 }}>{entry.text}</div>
                    </>
                  ) : (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: 15, color: 'var(--accent-deep)' }}>
                          ✦ {entry.result?.headline || 'Co-Pilot Riff'}
                        </strong>
                        <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{entry.timestamp}</span>
                      </div>
                      <div style={{ fontSize: 15, lineHeight: 1.6 }}>{entry.text}</div>

                      {entry.result?.fact_check_flags && entry.result.fact_check_flags.length > 0 && (
                        <div className="callout-amber">
                          <AlertTriangleIcon size={16} />
                          <div>
                            <strong>Fact Check:</strong> {entry.result.fact_check_flags.join(' · ')}
                          </div>
                        </div>
                      )}

                      {entry.result?.suggested_phrases && entry.result.suggested_phrases.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          <div className="field-label" style={{ marginBottom: 0, color: 'var(--success)' }}>
                            Say Aloud (Tap to Pin)
                          </div>
                          {entry.result.suggested_phrases.map((ph, i) => (
                            <Button
                              key={i}
                              variant="secondary"
                              size="sm"
                              onClick={() => pinPhrase(ph)}
                              style={{ justifyContent: 'flex-start', whiteSpace: 'normal', textAlign: 'left', height: 'auto', padding: '10px 14px' }}
                            >
                              “{ph}”
                            </Button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </Row>
              ))
            )}
            {riffLoading && (
              <div style={{ padding: 8, fontSize: 14, fontWeight: 700, color: 'var(--accent)' }}>
                ✦ Riffing with your meeting context…
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: 12 }}>
            <div style={{ flex: 1 }}>
              <Input
                value={riffInput}
                onChange={e => setRiffInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !riffLoading) void sendRiff();
                }}
                placeholder="Ask or riff a quick idea aloud…"
              />
            </div>
            <Button variant="primary" loading={riffLoading} disabled={!riffInput.trim()} onClick={() => void sendRiff()}>
              <SendIcon size={15} /> Riff
            </Button>
          </div>
        </Card>

        {/* Right: Tabbed Notes OR Agenda & Leverage */}
        <Card>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Chip active={rightTab === 'notes'} onClick={() => setRightTab('notes')}>
              📝 Live Notes &amp; Captions
            </Chip>
            <Chip active={rightTab === 'agenda'} onClick={() => setRightTab('agenda')}>
              ✓ Agenda &amp; Leverage ({pinnedTakeaways.length})
            </Chip>
          </div>

          {rightTab === 'notes' ? (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {['[DECISION]', '[ACTION: ME]', '[BLOCKER]'].map(tag => (
                  <Chip
                    key={tag}
                    onClick={() => setScratchpad(prev => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${tag} `)}
                  >
                    + {tag}
                  </Chip>
                ))}
              </div>

              <Textarea
                rows={13}
                value={scratchpad}
                onChange={e => setScratchpad(e.target.value)}
                placeholder="Live mic captions and notes land here automatically. Click 'End Call & Extract' when the call finishes."
                style={{ minHeight: 300, fontSize: 15, lineHeight: 1.65 }}
              />

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  {scratchpad.trim().length} characters
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {outcomeResult?.follow_up_draft && (
                    <Button variant="secondary" onClick={() => setDrawerOpen(true)}>
                      <MailIcon size={15} /> Review Email
                    </Button>
                  )}
                  <Button variant="primary" loading={endingCall} onClick={handleEndCallAndAnalyze}>
                    <SparklesIcon size={15} /> End Call &amp; Extract
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <div className="field-label">Checkable Call Agenda</div>
                <div className="rows-stack">
                  {agendaItems.map((item, idx) => (
                    <Row key={idx} onClick={() => setCheckedAgenda(prev => ({ ...prev, [idx]: !prev[idx] }))}>
                      <input
                        type="checkbox"
                        checked={!!checkedAgenda[idx]}
                        readOnly
                        style={{ width: 18, height: 18, accentColor: 'var(--accent)' }}
                      />
                      <span style={{ textDecoration: checkedAgenda[idx] ? 'line-through' : 'none', color: checkedAgenda[idx] ? 'var(--text-secondary)' : 'var(--text-primary)' }}>
                        {item}
                      </span>
                    </Row>
                  ))}
                </div>
              </div>

              <div className="two-col" style={{ gap: 12 }}>
                <div className="clay-well">
                  <div className="field-label" style={{ color: 'var(--success)' }}>They Owe You</div>
                  <div style={{ fontSize: 24, fontWeight: 800 }}>{counterpartyLeverage.theyOwe.length}</div>
                </div>
                <div className="clay-well">
                  <div className="field-label" style={{ color: 'var(--warning)' }}>You Owe Them</div>
                  <div style={{ fontSize: 24, fontWeight: 800 }}>{counterpartyLeverage.youOwe.length}</div>
                </div>
              </div>

              <div>
                <div className="field-label"><PinIcon size={13} /> Pinned Phrases ({pinnedTakeaways.length})</div>
                {pinnedTakeaways.length === 0 ? (
                  <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                    Tap any “Say Aloud” line on the left to pin it here.
                  </div>
                ) : (
                  <div className="rows-stack">
                    {pinnedTakeaways.slice(0, 5).map((p, i) => (
                      <Row key={i} selected style={{ cursor: 'default' }}>
                        <span>{p}</span>
                      </Row>
                    ))}
                  </div>
                )}
              </div>

              {contacts.length > 0 && (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                  Stakeholders: {contacts.slice(0, 4).map(c => c.name).join(', ')}
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      <FollowUpEmailDrawer
        open={drawerOpen}
        meetingId={selectedId}
        meetingTitle={activeMeeting?.title}
        draft={outcomeResult?.follow_up_draft || null}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
