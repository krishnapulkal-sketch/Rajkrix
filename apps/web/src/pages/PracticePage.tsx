import { useEffect, useMemo, useRef, useState } from 'react';
import { briefingsApi, commitmentsApi, meetingsApi } from '../api';
import type { Briefing, BriefingMessage, Meeting, Reminder } from '../api';
import { useApp, useToast } from '../store';
import { CalendarMascot, CaughtUpMascot, QuizCoachMascot, type QuizCoachMood } from '../components/Mascots';
import { Button, Card, Chip, EmptyState, Input, Row, Select } from '../components/clay';
import { BookOpenIcon, MicIcon, TargetIcon, VolumeIcon } from '../components/Icons';
import { SparkleBurst } from '../components/SparkleBurst';

type StudioTab = 'quiz' | 'simulator' | 'diction';
type Difficulty = 'warmup' | 'executive' | 'tough';

interface QuizQuestion {
  id: string;
  category: string;
  prompt: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

interface SimTurn {
  id: string;
  speaker: 'stakeholder' | 'you';
  name: string;
  text: string;
  coachFeedback?: {
    score: number;
    tip: string;
    wordsUsed: string[];
  };
  timestamp: string;
}

interface DictionWord {
  word: string;
  phonetic: string;
  category: 'Executive Clarity' | 'Negotiation' | 'Risk & Security' | 'Alignment';
  meaning: string;
  replaces: string;
  example: (meetingTitle: string) => string;
}

const DICTION_WORDS: DictionWord[] = [
  {
    word: 'Mitigate',
    phonetic: '/ˈmɪt.ɪ.ɡeɪt/',
    category: 'Risk & Security',
    meaning: 'Reduce the severity, impact, or likelihood of a risk before it happens.',
    replaces: '"fix or reduce a problem"',
    example: title => `"To mitigate cutover risk ahead of ${title}, we will run regional canary batches."`,
  },
  {
    word: 'Pragmatic',
    phonetic: '/præɡˈmæt.ɪk/',
    category: 'Executive Clarity',
    meaning: 'Focused on practical, realistic outcomes rather than abstract theory.',
    replaces: '"realistic / practical"',
    example: title => `"Let us take a pragmatic approach to ${title} and ship phase one this Friday."`,
  },
  {
    word: 'Cadence',
    phonetic: '/ˈkeɪ.dəns/',
    category: 'Alignment',
    meaning: 'A predictable, recurring rhythm for updates, check-ins, or releases.',
    replaces: '"regular schedule"',
    example: () => '"We can keep a weekly 15-minute alignment cadence until launch sign-off."',
  },
  {
    word: 'Concur',
    phonetic: '/kənˈkɜːr/',
    category: 'Alignment',
    meaning: 'Formally agree with a proposal or conclusion with executive brevity.',
    replaces: '"I agree with you"',
    example: () => '"I concur with Legal on holding final sign-off until staging keys are verified."',
  },
  {
    word: 'Contingency',
    phonetic: '/kənˈtɪn.dʒən.si/',
    category: 'Risk & Security',
    meaning: 'A pre-planned backup action ready if the primary plan encounters trouble.',
    replaces: '"backup plan"',
    example: title => `"Our contingency for ${title} includes an instant one-click rollback path."`,
  },
  {
    word: 'Precedent',
    phonetic: '/ˈpres.ɪ.dənt/',
    category: 'Negotiation',
    meaning: 'An earlier decision or standard that guides how current requests should be handled.',
    replaces: '"what we did before"',
    example: () => '"Granting a custom SLA here sets a precedent we will need to honor across Q4 accounts."',
  },
  {
    word: 'Bottleneck',
    phonetic: '/ˈbɒt.əl.nek/',
    category: 'Executive Clarity',
    meaning: 'The single constraint slowing down an entire workflow or delivery timeline.',
    replaces: '"the thing holding everything up"',
    example: () => '"Right now, staging credential provisioning is our only bottleneck to completion."',
  },
  {
    word: 'Non-starter',
    phonetic: '/ˌnɒnˈstɑːr.tər/',
    category: 'Negotiation',
    meaning: 'A proposal or term that cannot be accepted under any realistic conditions.',
    replaces: '"definitely impossible"',
    example: () => '"Unencrypted PII export is a non-starter for security compliance; let us tokenize instead."',
  },
  {
    word: 'Remediation',
    phonetic: '/rɪˌmiː.diˈeɪ.ʃən/',
    category: 'Risk & Security',
    meaning: 'Structured corrective steps to close a vulnerability or compliance gap.',
    replaces: '"fixing the issue"',
    example: () => '"Our remediation timeline closes all two remaining audit findings by Wednesday."',
  },
  {
    word: 'Guardrail',
    phonetic: '/ˈɡɑːrd.reɪl/',
    category: 'Risk & Security',
    meaning: 'An automated boundary or policy check that prevents costly mistakes.',
    replaces: '"safety limit"',
    example: () => '"Every automated action stays behind a human-in-the-loop guardrail."',
  },
  {
    word: 'Consensus',
    phonetic: '/kənˈsen.səs/',
    category: 'Alignment',
    meaning: 'Broad shared agreement across stakeholders before committing resources.',
    replaces: '"everyone agreeing"',
    example: title => `"Our goal in ${title} is reaching consensus on owners and target dates."`,
  },
  {
    word: 'Trade-off',
    phonetic: '/ˈtreɪd.ɒf/',
    category: 'Negotiation',
    meaning: 'An explicit balance between competing priorities (e.g., speed vs. scope).',
    replaces: '"giving up one thing for another"',
    example: () => '"The trade-off is clear: either defer analytics v2 or add two QA days post-cutover."',
  },
];

function speakText(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    utt.rate = 0.98;
    window.speechSynthesis.speak(utt);
  } catch {
    // ignore unsupported browsers
  }
}

function buildBaselineQuiz(
  meeting: Meeting | null,
  briefing: Briefing | null,
  reminders: Reminder[]
): QuizQuestion[] {
  const title = meeting?.title || 'your upcoming executive meeting';
  const purpose = meeting?.purpose || 'alignment on key priorities, blockers, and next steps';
  const priorities = (briefing?.strategic_priorities ?? []).map((p: any) =>
    typeof p === 'string' ? p : p.title || p.detail || ''
  ).filter(Boolean);
  const talking = (briefing?.talking_points ?? []).map((tp: any) =>
    typeof tp === 'string' ? tp : tp.point || ''
  ).filter(Boolean);
  const topPriority = priorities[0] || `Validate concrete timeline & owners for ${purpose}`;
  const topPoint = talking[0] || 'Lead with verified evidence and confirm explicit fallback guardrails';
  const openTask = reminders.find(r => r.status !== 'completed')?.description || 'Confirm unresolved blockers and assign due dates';

  return [
    {
      id: 'q1',
      category: 'Strategic Objective',
      prompt: `Opening "${title}", what is the highest-leverage outcome to anchor in the first 3 minutes?`,
      options: [
        topPriority,
        'Walk line-by-line through routine status updates with no decision goal',
        'Defer all open risks until an unscheduled follow-up next quarter',
        'Skip stakeholder alignment and start discussing unrelated backlog items',
      ],
      correctIndex: 0,
      explanation: `Anchoring early on "${topPriority}" keeps the room focused on decisions and prevents status drift.`,
    },
    {
      id: 'q2',
      category: 'Executive Diction',
      prompt: 'A stakeholder asks: "What happens if this migration hits unexpected downtime?" Which response sounds strongest?',
      options: [
        '"We probably have a backup somewhere if things break."',
        '"To mitigate downtime risk, our contingency uses canary batches with an automated rollback guardrail."',
        '"Let us hope nothing goes wrong on Friday night."',
        '"Engineering handles that later after launch."',
      ],
      correctIndex: 1,
      explanation: 'Using precise diction ("mitigate", "contingency", "guardrail") communicates preparedness and calm executive control.',
    },
    {
      id: 'q3',
      category: 'Inter-Meeting Accountability',
      prompt: `Which open commitment or follow-up should you explicitly verify during "${title}"?`,
      options: [
        openTask,
        'Ignore prior action items unless someone brings them up',
        'Auto-send unreviewed email summaries before human approval',
        'Mark unconfirmed AI inferences as direct signed contracts',
      ],
      correctIndex: 0,
      explanation: 'Closing the loop on active reminders builds trust and respects the draft-only / verified-evidence boundary.',
    },
    {
      id: 'q4',
      category: 'Prepared Talking Point',
      prompt: 'When an attendee challenges scope vs. timeline, what is your prepared talking point?',
      options: [
        'Agree to every request immediately without noting timeline impact',
        topPoint,
        'End the meeting early without proposing options',
        'Commit external teams without confirming capacity',
      ],
      correctIndex: 1,
      explanation: `Leading with your prepared point ("${topPoint}") turns pushback into an explicit trade-off discussion.`,
    },
  ];
}

export default function PracticePage() {
  const { state, dispatch } = useApp();
  const toast = useToast();

  const [tab, setTab] = useState<StudioTab>('quiz');
  const [coachMood, setCoachMood] = useState<QuizCoachMood>('idle');
  const [burstKey, setBurstKey] = useState(0);

  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [selectedMeeting, setSelectedMeeting] = useState<Meeting | null>(null);
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [reminders, setReminders] = useState<Reminder[]>([]);

  // ── QUIZ STATE ──
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [qIdx, setQIdx] = useState(0);
  const [selectedOpt, setSelectedOpt] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [quizDone, setQuizDone] = useState(false);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);

  // ── SIMULATOR STATE ──
  const [difficulty, setDifficulty] = useState<Difficulty>('executive');
  const [persona, setPersona] = useState('David Miller (Stakeholder)');
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [simSecondsLeft, setSimSecondsLeft] = useState(180);
  const [timerActive, setTimerActive] = useState(false);
  const [simTurns, setSimTurns] = useState<SimTurn[]>([]);
  const [simInput, setSimInput] = useState('');
  const [simThinking, setSimThinking] = useState(false);
  const [recording, setRecording] = useState(false);
  const recognitionRef = useRef<any>(null);
  const simEndRef = useRef<HTMLDivElement>(null);

  // ── DICTION STATE ──
  const [dictionSearch, setDictionSearch] = useState('');
  const [dictionCat, setDictionCat] = useState<'All' | DictionWord['category']>('All');
  const [usedWords, setUsedWords] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    meetingsApi
      .list(15, 'upcoming')
      .then(list => {
        const rows = list ?? [];
        setMeetings(rows);
        if (rows.length > 0) {
          const picked = state.selectedMeetingId
            ? rows.find(m => m.id === state.selectedMeetingId) || rows[0]
            : rows[0];
          setSelectedMeeting(picked);
        }
      })
      .catch(() => setMeetings([]));
  }, [state.selectedMeetingId]);

  useEffect(() => {
    if (!selectedMeeting?.id) {
      setBriefing(null);
      setQuestions(buildBaselineQuiz(null, null, []));
      return;
    }
    Promise.allSettled([
      briefingsApi.latest(selectedMeeting.id),
      commitmentsApi.list({ status: 'pending' }),
    ]).then(([bRes, cRes]) => {
      const b = bRes.status === 'fulfilled' ? bRes.value : null;
      const rems = cRes.status === 'fulfilled' ? (cRes.value ?? []) : [];
      setBriefing(b);
      setReminders(rems);
      setQuestions(buildBaselineQuiz(selectedMeeting, b, rems));
      setQIdx(0);
      setSelectedOpt(null);
      setScore(0);
      setStreak(0);
      setQuizDone(false);

      const firstAtt = b?.attendee_profiles?.[0];
      if (firstAtt?.name) {
        setPersona(`${firstAtt.name}${firstAtt.role ? ` (${firstAtt.role})` : ''}`);
      }
    });
  }, [selectedMeeting]);

  // Countdown timer for Real-Time Simulator
  useEffect(() => {
    if (!timerActive || simSecondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSimSecondsLeft(s => {
        if (s <= 1) {
          setTimerActive(false);
          toast('Practice round complete! Review your coaching summary.', 'info', '⏱');
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerActive, simSecondsLeft, toast]);

  useEffect(() => {
    simEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [simTurns, simThinking]);

  const pulseCoachMood = (mood: QuizCoachMood, ms = 1600) => {
    setCoachMood(mood);
    window.setTimeout(() => setCoachMood('idle'), ms);
  };

  // ── QUIZ HANDLERS ──
  const currentQ = questions[qIdx];

  const handleChooseOption = (idx: number) => {
    if (selectedOpt !== null || !currentQ) return;
    setSelectedOpt(idx);
    if (idx === currentQ.correctIndex) {
      setScore(s => s + 1);
      setStreak(st => st + 1);
      setBurstKey(k => k + 1);
      pulseCoachMood('correct');
    } else {
      setStreak(0);
      pulseCoachMood('oops');
    }
  };

  const handleNextQuestion = () => {
    if (qIdx + 1 >= questions.length) {
      setQuizDone(true);
      setBurstKey(k => k + 1);
      pulseCoachMood('correct', 2200);
    } else {
      setQIdx(i => i + 1);
      setSelectedOpt(null);
      setCoachMood('idle');
    }
  };

  const handleRestartQuiz = () => {
    setQIdx(0);
    setSelectedOpt(null);
    setScore(0);
    setStreak(0);
    setQuizDone(false);
    setCoachMood('idle');
  };

  const handleGenerateAiQuiz = async () => {
    if (!selectedMeeting) {
      toast('Select a meeting first to generate a custom AI quiz', 'info', 'ℹ');
      return;
    }
    setGeneratingQuiz(true);
    setCoachMood('curious');
    try {
      const res = await briefingsApi.askFollowUp(
        selectedMeeting.id,
        'Generate 3 crisp preparation quiz questions in JSON array format with keys: prompt, options (4 strings), correctIndex (0-3), explanation. Ground them in this meeting purpose, priorities, and risks.'
      );
      const raw = res?.answer ?? '';
      const jsonMatch = raw.match(/\[[\s\S]*\]/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const formatted: QuizQuestion[] = parsed.slice(0, 5).map((q: any, i: number) => ({
            id: `ai-${Date.now()}-${i}`,
            category: 'AI Meeting Scenario',
            prompt: String(q.prompt || 'Scenario check'),
            options: Array.isArray(q.options) && q.options.length >= 2 ? q.options.map(String) : ['Proceed carefully', 'Defer'],
            correctIndex: typeof q.correctIndex === 'number' ? q.correctIndex : 0,
            explanation: String(q.explanation || 'Grounded in your meeting briefing.'),
          }));
          setQuestions(formatted);
          handleRestartQuiz();
          toast(`Generated ${formatted.length} live questions from your briefing`, 'success', '✓');
          pulseCoachMood('correct');
          return;
        }
      }
      throw new Error('Using briefing scenario set');
    } catch {
      setQuestions(buildBaselineQuiz(selectedMeeting, briefing, reminders));
      handleRestartQuiz();
      toast('Refreshed quiz from meeting briefing & reminders', 'info', '✦');
      setCoachMood('idle');
    } finally {
      setGeneratingQuiz(false);
    }
  };

  // ── SIMULATOR HANDLERS ──
  const openerForDifficulty = (diff: Difficulty, m: Meeting | null): string => {
    const topic = m?.title || 'this initiative';
    if (diff === 'warmup') {
      return `Hi, thanks for making time before ${topic}. In 30 seconds, what is the primary outcome we need to agree on today?`;
    }
    if (diff === 'tough') {
      return `I am looking at the timeline for ${topic} and frankly we cannot afford downtime or scope creep. What concrete contingency guarantees this stays safe?`;
    }
    return `Before we align in ${topic}, walk me through the biggest bottleneck right now and how your team plans to mitigate risk.`;
  };

  const handleStartSimulator = () => {
    const opening = openerForDifficulty(difficulty, selectedMeeting);
    setSimTurns([
      {
        id: `sim-open-${Date.now()}`,
        speaker: 'stakeholder',
        name: persona,
        text: opening,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    setSimSecondsLeft(180);
    setTimerActive(true);
    setCoachMood('speaking');
    if (ttsEnabled) speakText(opening);
    window.setTimeout(() => setCoachMood('idle'), 1600);
  };

  const evaluateReplyDictionAndClarity = (text: string): { score: number; tip: string; wordsUsed: string[] } => {
    const lower = text.toLowerCase();
    const matched = DICTION_WORDS.filter(d => lower.includes(d.word.toLowerCase())).map(d => d.word);
    if (matched.length > 0) {
      setUsedWords(prev => new Set([...prev, ...matched]));
    }
    const wordCount = text.trim().split(/\s+/).length;
    const base = wordCount >= 12 && wordCount <= 55 ? 84 : wordCount > 55 ? 77 : 72;
    const bonus = Math.min(14, matched.length * 6);
    const total = Math.min(99, base + bonus);
    const tip =
      matched.length > 0
        ? `Strong executive diction (${matched.join(', ')}). Crisp framing for stakeholder alignment.`
        : wordCount < 10
          ? 'Add a concrete metric or diction anchor like "mitigate" or "contingency" to sound decisive.'
          : 'Clear answer — try weaving in a power word like "guardrail" or "trade-off" for extra punch.';
    return { score: total, tip, wordsUsed: matched };
  };

  const handleSendSimReply = async () => {
    const reply = simInput.trim();
    if (!reply || simThinking) return;

    const feedback = evaluateReplyDictionAndClarity(reply);
    const userTurn: SimTurn = {
      id: `sim-u-${Date.now()}`,
      speaker: 'you',
      name: 'You (Practice)',
      text: reply,
      coachFeedback: feedback,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...simTurns, userTurn];
    setSimTurns(nextHistory);
    setSimInput('');
    setSimThinking(true);
    setCoachMood('curious');

    if (feedback.wordsUsed.length > 0) {
      setBurstKey(k => k + 1);
      toast(`Power vocabulary detected: ${feedback.wordsUsed.join(', ')}`, 'success', '✦');
    }

    let nextStakeholderText = '';
    try {
      if (selectedMeeting) {
        const msgHist: BriefingMessage[] = nextHistory.slice(-6).map(t => ({
          role: t.speaker === 'you' ? 'user' : 'assistant',
          content: t.text,
        }));
        const res = await briefingsApi.askFollowUp(
          selectedMeeting.id,
          `[REAL-TIME SIMULATOR ROLEPLAY as ${persona}, intensity=${difficulty}] Respond concisely in character (2-3 sentences max) to the user's answer above, asking one sharp follow-up question to test readiness: "${reply}"`,
          msgHist
        );
        nextStakeholderText = res.answer;
      }
    } catch {
      // Fallback contextual roleplay follow-up
    }

    if (!nextStakeholderText) {
      nextStakeholderText =
        difficulty === 'tough'
          ? `Fair point, though what is the exact owner and deadline if staging slips by 48 hours? Give me the short version.`
          : `Understood. One follow-up before we wrap: who owns the next milestone and what should our weekly alignment cadence be?`;
    }

    setSimTurns(prev => [
      ...prev,
      {
        id: `sim-s-${Date.now()}`,
        speaker: 'stakeholder',
        name: persona,
        text: nextStakeholderText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    setSimThinking(false);
    setCoachMood(feedback.score >= 85 ? 'correct' : 'speaking');
    if (ttsEnabled) speakText(nextStakeholderText);
    window.setTimeout(() => setCoachMood('idle'), 1600);
  };

  const handleToggleSimVoice = () => {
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
        setSimInput(prev =>
          prev
            ? `${prev} To mitigate risk, our contingency plan keeps an automated guardrail.`
            : 'To mitigate risk, our contingency plan keeps an automated guardrail with a clear owner.'
        );
        toast('Practice voice response transcribed', 'info', '🎙');
      }, 1300);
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
        if (transcript) setSimInput(transcript);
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

  const filteredDiction = useMemo(() => {
    const q = dictionSearch.trim().toLowerCase();
    return DICTION_WORDS.filter(d => {
      if (dictionCat !== 'All' && d.category !== dictionCat) return false;
      if (!q) return true;
      return (
        d.word.toLowerCase().includes(q) ||
        d.meaning.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q)
      );
    });
  }, [dictionCat, dictionSearch]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="page-body">
      {/* Coach Header */}
      <Card style={{ position: 'relative' }}>
        <SparkleBurst triggerKey={burstKey} origin="center" />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div
              style={{ cursor: 'pointer' }}
              onClick={() => {
                setBurstKey(k => k + 1);
                pulseCoachMood(coachMood === 'correct' ? 'speaking' : 'correct', 1100);
              }}
              title="Tap Coach!"
            >
              <QuizCoachMascot mood={coachMood} size={64} />
            </div>
            <div>
              <h1 className="page-title">Meeting Prep Studio</h1>
              <div style={{ fontSize: 14, color: 'var(--text-secondary)', marginTop: 4 }}>
                Test readiness with an interactive Quiz, rehearse live in the Simulator, and sharpen executive Diction.
              </div>
            </div>
          </div>

          {meetings.length > 0 && (
            <div style={{ minWidth: 220 }}>
              <Select
                aria-label="Select meeting to practice"
                value={selectedMeeting?.id || ''}
                onChange={e => {
                  const m = meetings.find(x => x.id === e.target.value);
                  if (m) {
                    setSelectedMeeting(m);
                    dispatch({ type: 'SELECT_MEETING', id: m.id });
                  }
                }}
              >
                {meetings.map(m => (
                  <option key={m.id} value={m.id}>{m.title}</option>
                ))}
              </Select>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} role="tablist">
            {[
              { id: 'quiz' as const, label: '🎯 Meeting Quiz' },
              { id: 'simulator' as const, label: '🎙️ Real-Time Simulator' },
              { id: 'diction' as const, label: `📖 Diction (${usedWords.size}/${DICTION_WORDS.length})` },
            ].map(item => (
              <Chip key={item.id} active={tab === item.id} onClick={() => setTab(item.id)}>
                {item.label}
              </Chip>
            ))}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="badge badge-indigo">
              <TargetIcon size={12} /> Score: {score}/{questions.length}
            </span>
            <span className="badge badge-ready">
              <BookOpenIcon size={12} /> Practiced: {usedWords.size}
            </span>
          </div>
        </div>
      </Card>

      {/* TAB 1: QUIZ */}
      {tab === 'quiz' && (
        <>
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 16 }}>
              <div>
                <div className="card-title">Readiness Check: {selectedMeeting?.title || 'Executive Prep'}</div>
                <div style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
                  Streak: <strong>{streak}</strong> · Priorities, objections &amp; executive phrasing
                </div>
              </div>
              <Button variant="secondary" size="sm" loading={generatingQuiz} onClick={() => void handleGenerateAiQuiz()}>
                ✦ Generate AI Quiz
              </Button>
            </div>

            {quizDone ? (
              <div className="empty-state" style={{ position: 'relative' }}>
                <SparkleBurst triggerKey={burstKey} />
                <CaughtUpMascot size={88} />
                <div className="empty-title">
                  Quiz Complete — {Math.round((score / Math.max(1, questions.length)) * 100)}% Ready!
                </div>
                <div style={{ fontSize: 14, color: 'var(--text-secondary)', maxWidth: 440 }}>
                  You answered {score} out of {questions.length} scenarios correctly. Jump into the Simulator to rehearse speaking aloud.
                </div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <Button variant="primary" onClick={() => { setTab('simulator'); if (simTurns.length === 0) handleStartSimulator(); }}>
                    Start Simulator →
                  </Button>
                  <Button variant="secondary" onClick={handleRestartQuiz}>↻ Retake Quiz</Button>
                </div>
              </div>
            ) : currentQ ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <span className="badge badge-indigo">{currentQ.category}</span>
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)' }}>
                    Question {qIdx + 1} of {questions.length}
                  </span>
                </div>

                <div className="clay-well" style={{ padding: 6, borderRadius: 999 }}>
                  <div
                    style={{
                      height: 10,
                      borderRadius: 999,
                      background: 'var(--accent)',
                      width: `${Math.round(((qIdx + (selectedOpt !== null ? 1 : 0)) / questions.length) * 100)}%`,
                      transition: 'width 200ms ease',
                    }}
                  />
                </div>

                <div style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.4, color: 'var(--text-primary)' }}>
                  {currentQ.prompt}
                </div>

                <div className="rows-stack">
                  {currentQ.options.map((opt, idx) => {
                    const answered = selectedOpt !== null;
                    const isChosen = selectedOpt === idx;
                    const isCorrect = idx === currentQ.correctIndex;
                    return (
                      <Row
                        key={idx}
                        selected={isChosen}
                        onClick={() => {
                          if (!answered) handleChooseOption(idx);
                        }}
                        style={{
                          justifyContent: 'space-between',
                          background: answered && isCorrect
                            ? 'var(--success-soft)'
                            : answered && isChosen && !isCorrect
                              ? 'var(--danger-soft)'
                              : undefined,
                          cursor: answered ? 'default' : 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1 }}>
                          <span className="badge badge-indigo" style={{ minWidth: 30, justifyContent: 'center' }}>
                            {String.fromCharCode(65 + idx)}
                          </span>
                          <span style={{ fontSize: 15, fontWeight: 600 }}>{opt}</span>
                        </div>
                        {answered && isCorrect && <span className="badge badge-ready">Best Answer ✓</span>}
                        {answered && isChosen && !isCorrect && <span className="badge badge-danger">Weak Option</span>}
                      </Row>
                    );
                  })}
                </div>

                {selectedOpt !== null && (
                  <div className="clay-well" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', background: selectedOpt === currentQ.correctIndex ? 'var(--success-soft)' : 'var(--warning-soft)' }}>
                    <div style={{ flex: 1 }}>
                      <strong>{selectedOpt === currentQ.correctIndex ? '✓ Coach Verdict:' : 'Coach Feedback:'}</strong>{' '}
                      {currentQ.explanation}
                    </div>
                    <Button variant="primary" size="sm" onClick={handleNextQuestion}>
                      {qIdx + 1 >= questions.length ? 'Finish Quiz →' : 'Next Question →'}
                    </Button>
                  </div>
                )}
              </div>
            ) : null}
          </Card>
        </>
      )}

      {/* TAB 2: SIMULATOR */}
      {tab === 'simulator' && (
        <Card>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ width: 220 }}>
                <Input value={persona} onChange={e => setPersona(e.target.value)} placeholder="Stakeholder persona" />
              </div>
              <div style={{ width: 190 }}>
                <Select value={difficulty} onChange={e => setDifficulty(e.target.value as Difficulty)}>
                  <option value="warmup">Mode: Warm-Up</option>
                  <option value="executive">Mode: Executive Q&amp;A</option>
                  <option value="tough">Mode: Tough Objection</option>
                </Select>
              </div>
              <Chip active={ttsEnabled} onClick={() => setTtsEnabled(v => !v)}>
                <VolumeIcon size={14} /> {ttsEnabled ? 'Voice Out: On' : 'Voice Out: Off'}
              </Chip>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="badge badge-indigo">⏱ {formatTimer(simSecondsLeft)}</span>
              {simTurns.length === 0 ? (
                <Button variant="primary" size="sm" onClick={handleStartSimulator}>▶ Start Round</Button>
              ) : (
                <>
                  <Button variant="secondary" size="sm" onClick={() => setTimerActive(t => !t)}>
                    {timerActive ? 'Pause' : 'Resume'}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={handleStartSimulator}>↻ Restart</Button>
                </>
              )}
            </div>
          </div>

          <div className="clay-well" style={{ minHeight: 320, maxHeight: 420, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {simTurns.length === 0 ? (
              <div className="empty-state">
                <CalendarMascot size={78} />
                <div className="empty-title">Practice Before You Join</div>
                <div style={{ maxWidth: 420, fontSize: 14, color: 'var(--text-secondary)' }}>
                  Rehearse responding to <strong>{persona}</strong> in real time and receive instant delivery &amp; vocabulary coaching.
                </div>
                <Button variant="primary" onClick={handleStartSimulator}>▶ Start 3-Minute Practice Round</Button>
              </div>
            ) : (
              simTurns.map(turn => {
                const isYou = turn.speaker === 'you';
                return (
                  <div key={turn.id} style={{ display: 'flex', flexDirection: 'column', alignItems: isYou ? 'flex-end' : 'flex-start', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      {!isYou && <QuizCoachMascot mood={simThinking ? 'curious' : 'idle'} size={24} />}
                      <strong>{turn.name}</strong>
                      <span>{turn.timestamp}</span>
                    </div>
                    <div
                      style={{
                        maxWidth: '86%',
                        padding: 16,
                        borderRadius: 20,
                        background: isYou ? 'var(--accent)' : 'var(--clay-surface)',
                        color: isYou ? '#FFFFFF' : 'var(--text-primary)',
                      }}
                    >
                      {turn.text}
                    </div>
                    {turn.coachFeedback && (
                      <div className="badge badge-ready">
                        Coach Score: {turn.coachFeedback.score}/100 · {turn.coachFeedback.tip}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={simEndRef} />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="field-label" style={{ marginBottom: 0 }}>Insert power word:</span>
            {DICTION_WORDS.slice(0, 6).map(w => (
              <Chip
                key={w.word}
                active={usedWords.has(w.word)}
                onClick={() => setSimInput(prev => (prev ? `${prev} ${w.word.toLowerCase()}` : `${w.word}: `))}
                style={{ minHeight: 38, padding: '6px 12px', fontSize: 12.5 }}
              >
                {usedWords.has(w.word) ? `✓ ${w.word}` : `+ ${w.word}`}
              </Chip>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <Input
                disabled={simThinking}
                placeholder="Speak or type your live response…"
                value={simInput}
                onChange={e => setSimInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendSimReply();
                  }
                }}
              />
            </div>
            <Button variant={recording ? 'pressed' : 'secondary'} onClick={handleToggleSimVoice}>
              <MicIcon size={15} /> {recording ? 'Listening' : 'Voice'}
            </Button>
            <Button variant="primary" loading={simThinking} disabled={!simInput.trim()} onClick={() => void handleSendSimReply()}>
              Deliver Reply
            </Button>
          </div>
        </Card>
      )}

      {/* TAB 3: DICTION */}
      {tab === 'diction' && (
        <>
          <Card>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(['All', 'Executive Clarity', 'Negotiation', 'Risk & Security', 'Alignment'] as const).map(cat => (
                  <Chip key={cat} active={dictionCat === cat} onClick={() => setDictionCat(cat)}>
                    {cat}
                  </Chip>
                ))}
              </div>
              <div style={{ width: 240 }}>
                <Input placeholder="Search power words…" value={dictionSearch} onChange={e => setDictionSearch(e.target.value)} />
              </div>
            </div>
          </Card>

          {filteredDiction.length === 0 ? (
            <Card>
              <EmptyState pose="spur" title="No words match" description="Try another category or clear your search filter." />
            </Card>
          ) : (
            <div className="two-col">
              {filteredDiction.map(item => {
                const isUsed = usedWords.has(item.word);
                const sentence = item.example(selectedMeeting?.title || 'our review');
                return (
                  <Card key={item.word}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)' }}>
                          {item.word}{' '}
                          <span style={{ fontSize: 13, fontFamily: 'var(--font-mono)', fontWeight: 600, color: 'var(--text-secondary)' }}>
                            {item.phonetic}
                          </span>
                        </div>
                        <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>Upgrades {item.replaces}</div>
                      </div>
                      <span className={`badge ${isUsed ? 'badge-ready' : 'badge-indigo'}`}>
                        {isUsed ? '✓ Practiced' : item.category}
                      </span>
                    </div>

                    <div style={{ fontSize: 14.5, color: 'var(--text-primary)' }}>{item.meaning}</div>
                    <div className="clay-well" style={{ fontSize: 13.5, fontStyle: 'italic' }}>{sentence}</div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                      <Button variant="secondary" size="sm" onClick={() => speakText(`${item.word}. ${sentence.replace(/"/g, '')}`)}>
                        <VolumeIcon size={14} /> Pronounce
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => {
                          setTab('simulator');
                          if (simTurns.length === 0) handleStartSimulator();
                          setSimInput(sentence.replace(/^"|"$/g, ''));
                          toast(`Loaded "${item.word}" into Simulator`, 'info', '✦');
                        }}
                      >
                        Practice in Simulator →
                      </Button>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

