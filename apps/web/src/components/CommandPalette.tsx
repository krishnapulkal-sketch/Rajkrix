import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { contactsApi, integrationsApi, meetingsApi } from '../api';
import type { Contact, Meeting } from '../api';
import { useApp, useToast, type Page } from '../store';
import { SearchIcon } from './Icons';

interface CommandItem {
  id: string;
  group: 'Navigation' | 'Quick Actions' | 'Spur Prompts' | 'Contacts' | 'Meetings';
  title: string;
  subtitle?: string;
  shortcut?: string;
  run: () => void;
}

const PAGES: { page: Page; title: string; subtitle: string }[] = [
  { page: 'briefing', title: 'The Briefing', subtitle: 'Morning summary, priorities & evidence' },
  { page: 'live', title: 'Live Call Co-Pilot', subtitle: 'Distraction-free in-meeting mode, scratchpad & rebuttals' },
  { page: 'chat', title: 'Spur & Chat', subtitle: 'Executive sparring & tactical preparation' },
  { page: 'practice', title: 'Quiz & Simulator', subtitle: 'Practice readiness quiz, live roleplay & diction' },
  { page: 'dashboard', title: 'Dashboard', subtitle: 'Operational KPIs & meeting readiness' },
  { page: 'commitments', title: 'Reminders Ledger', subtitle: 'Confirm, edit, or dismiss commitments' },
  { page: 'meetings', title: 'Meetings', subtitle: 'Upcoming schedule & calendar items' },
  { page: 'contacts', title: 'All Contacts', subtitle: 'Counterparty dossiers & notes' },
  { page: 'projects', title: 'Projects', subtitle: 'Strategic initiatives & progress' },
  { page: 'intelligence', title: 'Intelligence', subtitle: 'OpenClaw recon & Hindsight memory' },
  { page: 'integrations', title: 'Integrations', subtitle: 'Connected workspace, bots & sync rules' },
  { page: 'settings', title: 'Settings', subtitle: 'Profile, appearance, notifications & security' },
];

export default function CommandPalette() {
  const { state, dispatch } = useApp();
  const toast = useToast();

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!state.commandPaletteOpen) return;
    setQuery('');
    setSelectedIdx(0);
    setTimeout(() => inputRef.current?.focus(), 20);

    Promise.allSettled([contactsApi.list(), meetingsApi.list(10, 'upcoming')]).then(([cRes, mRes]) => {
      if (cRes.status === 'fulfilled') setContacts(cRes.value ?? []);
      if (mRes.status === 'fulfilled') setMeetings(mRes.value ?? []);
    });
  }, [state.commandPaletteOpen]);

  const items = useMemo<CommandItem[]>(() => {
    const close = () => dispatch({ type: 'SET_COMMAND_PALETTE', open: false });

    const all: CommandItem[] = [
      ...PAGES.map(p => ({
        id: `nav-${p.page}`,
        group: 'Navigation' as const,
        title: `Go to ${p.title}`,
        subtitle: p.subtitle,
        run: () => {
          dispatch({ type: 'SET_PAGE', page: p.page });
          close();
        },
      })),
      {
        id: 'act-theme',
        group: 'Quick Actions',
        title: `Switch to ${state.theme === 'dark' ? 'Light' : 'Dark'} Mode`,
        subtitle: 'Toggle global workspace theme',
        run: () => {
          dispatch({ type: 'TOGGLE_THEME' });
          toast(`Switched to ${state.theme === 'dark' ? 'Light' : 'Dark'} theme`, 'success', '◐');
          close();
        },
      },
      {
        id: 'act-sync-cal',
        group: 'Quick Actions',
        title: 'Sync Google Calendar Now',
        subtitle: 'Pull latest upcoming events into your workspace',
        run: async () => {
          close();
          dispatch({ type: 'SET_SYNCING', value: true, label: 'Syncing Google Calendar…' });
          try {
            const res: any = await integrationsApi.calendarSync(true);
            toast(`Calendar synced (${res?.synced_count ?? res?.events_synced ?? 0} events)`, 'success', '✓');
          } catch (e: any) {
            toast(e?.message || 'Calendar sync failed', 'error', '✕');
          } finally {
            dispatch({ type: 'SET_SYNCING', value: false });
          }
        },
      },
      {
        id: 'spur-objections',
        group: 'Spur Prompts',
        title: 'Run Spur: Anticipate attendee objections',
        subtitle: 'Launch Executive Sparring with risk & objection prompt',
        run: () => dispatch({ type: 'LAUNCH_SPUR', prompt: 'What objections should I anticipate from attendees?' }),
      },
      {
        id: 'spur-unresolved',
        group: 'Spur Prompts',
        title: 'Run Spur: Most important unresolved issue',
        subtitle: 'Inspect highest-risk blockers before your next call',
        run: () => dispatch({ type: 'LAUNCH_SPUR', prompt: 'What is the most important unresolved issue before this meeting?' }),
      },
      {
        id: 'spur-questions',
        group: 'Spur Prompts',
        title: 'Run Spur: 3 strategic opening questions',
        subtitle: 'Generate high-leverage opening questions',
        run: () => dispatch({ type: 'LAUNCH_SPUR', prompt: 'What 3 strategic questions should I ask other participants?' }),
      },
      ...contacts.slice(0, 8).map(c => ({
        id: `contact-${c.id}`,
        group: 'Contacts' as const,
        title: c.name,
        subtitle: [c.role_title, c.organization].filter(Boolean).join(' · ') || c.email || 'Open in Spur prep',
        run: () =>
          dispatch({
            type: 'LAUNCH_SPUR',
            prompt: `Prepare quick talking points and unresolved commitments for ${c.name}`,
          }),
      })),
      ...meetings.slice(0, 6).map(m => ({
        id: `meeting-${m.id}`,
        group: 'Meetings' as const,
        title: m.title,
        subtitle: 'Open in Spur & Executive Sparring',
        run: () => {
          dispatch({ type: 'SET_PAGE', page: 'chat', meetingId: m.id });
          close();
        },
      })),
    ];

    const q = query.trim().toLowerCase();
    if (!q) return all.slice(0, 12);

    const matched = all.filter(
      it =>
        it.title.toLowerCase().includes(q) ||
        (it.subtitle ?? '').toLowerCase().includes(q) ||
        it.group.toLowerCase().includes(q)
    );

    // Allow custom free-form Spur run right from Command Palette
    if (query.trim().length > 2) {
      matched.unshift({
        id: 'spur-custom',
        group: 'Spur Prompts',
        title: `Ask Spur: "${query.trim()}"`,
        subtitle: 'Launch Spur & Chat and run this prompt immediately',
        shortcut: '↵ Run',
        run: () => dispatch({ type: 'LAUNCH_SPUR', prompt: query.trim() }),
      });
    }

    return matched.slice(0, 12);
  }, [contacts, dispatch, meetings, query, state.theme, toast]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!state.commandPaletteOpen) return null;

  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      dispatch({ type: 'SET_COMMAND_PALETTE', open: false });
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx(i => (items.length ? (i + 1) % items.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx(i => (items.length ? (i - 1 + items.length) % items.length : 0));
      return;
    }
    if (e.key === 'Enter' && items[selectedIdx]) {
      e.preventDefault();
      items[selectedIdx].run();
    }
  };

  return (
    <div
      className="cmdk-backdrop"
      onClick={() => dispatch({ type: 'SET_COMMAND_PALETTE', open: false })}
    >
      <div className="cmdk-modal" onClick={e => e.stopPropagation()} onKeyDown={handleKeyDown}>
        <div className="cmdk-input-row">
          <SearchIcon size={16} />
          <input
            ref={inputRef}
            className="cmdk-input"
            placeholder="Jump to a page, search contacts, toggle theme, or trigger Spur…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
          <kbd className="kbd-chip">Esc</kbd>
        </div>

        <div className="cmdk-list">
          {items.length === 0 ? (
            <div style={{ padding: '24px 16px', textAlign: 'center', fontSize: 12.5, color: 'var(--text-muted)' }}>
              No matching commands or contacts. Type a full prompt to run it in Spur.
            </div>
          ) : (
            items.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className={`cmdk-item ${idx === selectedIdx ? 'selected' : ''}`}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={item.run}
              >
                <div style={{ minWidth: 0, textAlign: 'left' }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                    {item.title}
                  </div>
                  {item.subtitle && (
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {item.subtitle}
                    </div>
                  )}
                </div>
                <span className="badge badge-indigo" style={{ flexShrink: 0 }}>
                  {item.shortcut ?? item.group}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
