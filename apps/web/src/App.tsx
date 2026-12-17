import { useEffect, useRef, useState } from 'react';
import { AppProvider, useApp, useToast } from './store';
import Sidebar from './Sidebar';
import ToastArea from './ToastArea';
import AuthModal from './AuthModal';
import CommandPalette from './components/CommandPalette';
import { authApi, meetingsApi, setToken, type Meeting } from './api';
import {
  MessageSquareIcon,
  MoonIcon,
  RadioIcon,
  SearchIcon,
  SparklesIcon,
  SunIcon,
  ZapIcon,
} from './components/Icons';
import DashboardPage from './pages/DashboardPage';
import MeetingsPage from './pages/MeetingsPage';
import BriefingPage from './pages/BriefingPage';
import ChatPage from './pages/ChatPage';
import CommitmentsPage from './pages/CommitmentsPage';
import ContactsPage from './pages/ContactsPage';
import ProjectsPage from './pages/ProjectsPage';
import IntelligencePage from './pages/IntelligencePage';
import IntegrationsPage from './pages/IntegrationsPage';
import PracticePage from './pages/PracticePage';
import LiveCallPage from './pages/LiveCallPage';
import SettingsPage from './pages/SettingsPage';
import WelcomeLoginPage from './pages/WelcomeLoginPage';

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  chat:         { title: 'Spur & Agent Chat',   subtitle: 'Pre-meeting sparring & quick advisory' },
  live:         { title: 'Live Call Co-Pilot',  subtitle: 'Calm in-meeting captions, riffing & scratchpad' },
  practice:     { title: 'Quiz & Practice',     subtitle: 'Readiness check, simulator & vocabulary' },
  dashboard:    { title: 'Dashboard',           subtitle: 'Daily schedule, reminders & overview' },
  briefing:     { title: 'The Briefing',        subtitle: 'Morning summary & evidence citations' },
  commitments:  { title: 'Reminders Ledger',    subtitle: 'Track commitments owed & due dates' },
  meetings:     { title: 'Meetings',            subtitle: 'Upcoming calls & preparation state' },
  contacts:     { title: 'All Contacts',        subtitle: 'Stakeholder leverage & trust scores' },
  projects:     { title: 'Projects',            subtitle: 'Strategic initiatives & milestones' },
  intelligence: { title: 'Intelligence',        subtitle: 'OpenClaw recon & long-term memory' },
  integrations: { title: 'Integrations',        subtitle: 'Calendar, OpenClaw bot & memory connections' },
  settings:     { title: 'Settings',            subtitle: 'Profile, theme, notifications & security' },
};

function Router() {
  const { state } = useApp();
  switch (state.page) {
    case 'chat':         return <ChatPage />;
    case 'live':         return <LiveCallPage />;
    case 'practice':     return <PracticePage />;
    case 'dashboard':    return <DashboardPage />;
    case 'meetings':     return <MeetingsPage />;
    case 'briefing':     return <BriefingPage />;
    case 'commitments':  return <CommitmentsPage />;
    case 'contacts':     return <ContactsPage />;
    case 'projects':     return <ProjectsPage />;
    case 'intelligence': return <IntelligencePage />;
    case 'integrations': return <IntegrationsPage />;
    case 'settings':     return <SettingsPage />;
    default:             return <DashboardPage />;
  }
}

function Shell() {
  const { state, dispatch } = useApp();
  const toast = useToast();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [imminentMeeting, setImminentMeeting] = useState<{ meeting: Meeting; minsLeft: number } | null>(null);
  const oauthHandledRef = useRef<string | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        dispatch({ type: 'SET_COMMAND_PALETTE', open: !state.commandPaletteOpen });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dispatch, state.commandPaletteOpen]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const callbackState = params.get('state');

    if (code && oauthHandledRef.current !== code) {
      oauthHandledRef.current = code;
      window.history.replaceState({}, document.title, window.location.pathname);
      const redirectUri = `${window.location.origin}/auth/google/callback`;
      toast('Connecting Google account…', 'info', '✦');

      authApi.googleCallback(code, redirectUri, callbackState || undefined)
        .then(res => {
          setToken(res.access_token);
          dispatch({ type: 'LOGIN', user: res.user });
          toast(`Connected as ${res.user.full_name || res.user.email}`, 'success', '✓');
        })
        .catch(err => {
          toast(err.message || 'Google Sign-In failed', 'error', '✗');
        });
    }
  }, [dispatch, toast]);

  useEffect(() => {
    if (!state.isAuthenticated) {
      setImminentMeeting(null);
      return;
    }
    const checkImminent = () => {
      meetingsApi
        .list(5, 'upcoming')
        .then(rows => {
          const now = Date.now();
          const soon = (rows ?? []).find(m => {
            const diffMin = Math.round((new Date(m.start_time).getTime() - now) / 60000);
            return diffMin >= 0 && diffMin <= 60;
          });
          if (soon) {
            const minsLeft = Math.max(1, Math.round((new Date(soon.start_time).getTime() - now) / 60000));
            setImminentMeeting({ meeting: soon, minsLeft });
          } else {
            setImminentMeeting(null);
          }
        })
        .catch(() => setImminentMeeting(null));
    };
    checkImminent();
    const timer = window.setInterval(checkImminent, 60000);
    return () => window.clearInterval(timer);
  }, [state.isAuthenticated]);

  if (!state.isAuthenticated || !state.user) {
    return (
      <>
        <WelcomeLoginPage />
        <ToastArea />
      </>
    );
  }

  const currentMeta = PAGE_META[state.page] || { title: 'Executive Prep', subtitle: 'Autonomous Meeting Intelligence' };

  return (
    <div className="app-layout">
      {state.syncing && <div className="top-sync-bar" aria-label={state.syncLabel || 'Syncing'} />}

      {/* Mobile Glass Header */}
      <header className="mobile-header no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle navigation menu"
            style={{ minWidth: 44, padding: '8px 12px' }}
          >
            {mobileOpen ? '✕' : '☰'}
          </button>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {currentMeta.title}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => dispatch({ type: 'SET_COMMAND_PALETTE', open: true })}
            aria-label="Open Search"
            style={{ minWidth: 44, padding: '8px 12px' }}
          >
            <SearchIcon size={15} />
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => dispatch({ type: 'TOGGLE_THEME' })}
            aria-label="Toggle theme"
            style={{ minWidth: 44, padding: '8px 12px' }}
          >
            {state.theme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
          </button>
        </div>
      </header>

      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="no-print"
          style={{ position: 'fixed', inset: 0, background: 'var(--backdrop-dim)', backdropFilter: 'blur(6px)', zIndex: 90 }}
          onClick={() => setMobileOpen(false)}
        />
      )}

      <Sidebar
        onOpenAuth={() => setShowAuthModal(true)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
      />

      <main className="main-content">
        {/* Desktop Sticky Glass Topbar */}
        <header className="topbar no-print">
          <div>
            <div className="topbar-title">{currentMeta.title}</div>
            <div className="topbar-subtitle">{currentMeta.subtitle}</div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <button
              type="button"
              className="cmdk-trigger"
              onClick={() => dispatch({ type: 'SET_COMMAND_PALETTE', open: true })}
              title="Command Palette (Ctrl/Cmd + K)"
            >
              <SearchIcon size={14} />
              <span>Search or ask Spur…</span>
              <kbd className="kbd-chip">⌘K</kbd>
            </button>

            <button
              type="button"
              className="theme-toggle-btn"
              onClick={() => dispatch({ type: 'TOGGLE_THEME' })}
              aria-label="Toggle Light/Dark theme"
            >
              {state.theme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
              <span>{state.theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => dispatch({ type: 'LOGOUT' })}
              title="Sign out"
            >
              Sign Out
            </button>
          </div>
        </header>

        {/* Pre-Meeting Countdown Pill */}
        {imminentMeeting && state.page !== 'chat' && state.page !== 'live' && (
          <div className="countdown-banner no-print">
            <div className="countdown-pill">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span className="epistemic-pulse" />
                <span>
                  <strong>{imminentMeeting.meeting.title}</strong> starts in <strong>{imminentMeeting.minsLeft}m</strong>
                </span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    dispatch({
                      type: 'SET_PAGE',
                      page: 'live',
                      meetingId: imminentMeeting.meeting.id,
                    })
                  }
                >
                  Live Co-Pilot
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() =>
                    dispatch({
                      type: 'LAUNCH_SPUR',
                      meetingId: imminentMeeting.meeting.id,
                      prompt: `Give me a 2-minute briefing and top talking points for ${imminentMeeting.meeting.title}.`,
                    })
                  }
                >
                  2-Min Prep →
                </button>
              </div>
            </div>
          </div>
        )}

        <div key={state.page} className="view-enter" style={{ width: '100%' }}>
          <Router />
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav no-print" aria-label="Mobile quick navigation">
        {[
          { page: 'dashboard' as const, label: 'Home', icon: <ZapIcon size={16} /> },
          { page: 'briefing' as const, label: 'Brief', icon: <SparklesIcon size={16} /> },
          { page: 'live' as const, label: 'Live', icon: <RadioIcon size={16} /> },
          { page: 'chat' as const, label: 'Spur', icon: <MessageSquareIcon size={16} /> },
        ].map(item => {
          const active = state.page === item.page;
          return (
            <button
              key={item.page}
              type="button"
              onClick={() => dispatch({ type: 'SET_PAGE', page: item.page })}
              style={{
                minHeight: 44,
                minWidth: 56,
                border: 'none',
                borderRadius: 16,
                background: active ? 'var(--clay-well)' : 'transparent',
                boxShadow: active ? 'var(--clay-inset)' : 'none',
                color: active ? 'var(--accent-deep)' : 'var(--text-secondary)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                fontSize: 11,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <CommandPalette />
      <ToastArea />
      {showAuthModal && <AuthModal onDismiss={() => setShowAuthModal(false)} />}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
