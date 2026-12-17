import type { ReactNode } from 'react';
import { useApp, type Page } from './store';
import {
  CalendarIcon,
  ClockIcon,
  CompassIcon,
  FolderIcon,
  MessageSquareIcon,
  PlugIcon,
  RadioIcon,
  SettingsIcon,
  SparklesIcon,
  TargetIcon,
  UsersIcon,
  ZapIcon,
} from './components/Icons';

interface SidebarProps {
  onOpenAuth?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export default function Sidebar({ onOpenAuth, mobileOpen, onCloseMobile }: SidebarProps) {
  const { state, dispatch } = useApp();

  const navigate = (page: Page) => {
    dispatch({ type: 'SET_PAGE', page });
    if (onCloseMobile) onCloseMobile();
  };

  const initial = state.user?.full_name
    ? state.user.full_name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase()
    : state.user?.email
      ? state.user.email[0].toUpperCase()
      : 'E';

  const navItem = (page: Page, label: string, icon: ReactNode) => (
    <button
      key={page}
      type="button"
      className={`nav-item ${state.page === page ? 'active' : ''}`}
      onClick={() => navigate(page)}
    >
      <span style={{ display: 'inline-flex', flexShrink: 0, color: state.page === page ? 'var(--accent)' : 'var(--text-secondary)' }}>
        {icon}
      </span>
      <span>{label}</span>
    </button>
  );

  return (
    <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`} aria-label="Primary navigation">
      <div className="sidebar-logo">
        <div className="sidebar-logo-icon">
          <SparklesIcon size={18} />
        </div>
        <div>
          <div className="sidebar-logo-text">Executive Prep</div>
          <div className="sidebar-logo-sub">Meeting Intelligence</div>
        </div>
      </div>

      <nav className="sidebar-nav-list">
        <div className="sidebar-section-label">Executive Suite</div>
        {navItem('briefing', 'Briefing', <SparklesIcon size={16} />)}
        {navItem('live', 'Live Call Co-Pilot', <RadioIcon size={16} />)}
        {navItem('chat', 'Spur & Chat', <MessageSquareIcon size={16} />)}
        {navItem('practice', 'Quiz & Practice', <TargetIcon size={16} />)}
        {navItem('dashboard', 'Dashboard', <ZapIcon size={16} />)}
        {navItem('commitments', 'Reminders', <ClockIcon size={16} />)}
        {navItem('meetings', 'Meetings', <CalendarIcon size={16} />)}

        <div className="sidebar-section-label">Relationships</div>
        {navItem('contacts', 'All Contacts', <UsersIcon size={16} />)}
        {navItem('projects', 'Projects', <FolderIcon size={16} />)}
        {navItem('intelligence', 'Intelligence', <CompassIcon size={16} />)}

        <div className="sidebar-section-label">Workspace</div>
        {navItem('integrations', 'Integrations', <PlugIcon size={16} />)}
        {navItem('settings', 'Settings', <SettingsIcon size={16} />)}
      </nav>

      <div className="sidebar-footer">
        <div
          className="user-profile-row"
          style={{ cursor: 'pointer' }}
          onClick={onOpenAuth}
          title={state.isAuthenticated ? 'Account Profile' : 'Click to Sign In'}
        >
          <div className="user-avatar">{initial}</div>
          <div className="user-info">
            <div className="user-name">
              {state.user?.full_name ?? (state.isAuthenticated ? 'Executive' : 'Demo Account')}
            </div>
            <div className="user-email">
              {state.user?.email ?? 'Sign in'}
            </div>
          </div>
          {state.isAuthenticated && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={e => {
                e.stopPropagation();
                dispatch({ type: 'LOGOUT' });
              }}
              title="Sign Out"
              aria-label="Sign out"
              style={{ minHeight: 36, padding: '4px 10px' }}
            >
              ↪
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
