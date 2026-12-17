import { useState } from 'react';
import { authApi, setToken } from '../api';
import { useApp, useToast } from '../store';
import { ExecDuo } from '../components/ExecDuo';
import { Button, Card } from '../components/clay';
import { MoonIcon, SparklesIcon, SunIcon } from '../components/Icons';

export default function WelcomeLoginPage() {
  const { state, dispatch } = useApp();
  const toast = useToast();
  const [includeCalendar, setIncludeCalendar] = useState(true);
  const [loading, setLoading] = useState(false);
  const [showOAuthHelp, setShowOAuthHelp] = useState(false);

  const activeRedirectUri = `${window.location.origin}/auth/google/callback`;
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

  const handleGoogleSignIn = async () => {
    setLoading(true);
    const redirectUri = activeRedirectUri;
    const oauthState = Math.random().toString(36).substring(2, 15);
    sessionStorage.setItem('oauth_state', oauthState);

    try {
      const res = await authApi.getGoogleAuthUrl(redirectUri, includeCalendar, oauthState);
      if (res.authorization_url) {
        window.location.href = res.authorization_url;
        return;
      }
      throw new Error('Google OAuth URL not configured');
    } catch (err: any) {
      if (!clientId) {
        toast(err?.message || 'Use Demo Account below to enter workspace', 'error', '✗');
        return;
      }
      const scopes = [
        'openid',
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/userinfo.profile',
      ];
      if (includeCalendar) {
        scopes.push(
          'https://www.googleapis.com/auth/calendar.readonly',
          'https://www.googleapis.com/auth/documents.readonly'
        );
      }
      const authUrl = `https://accounts.google.com/o/oauth2/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scopes.join(' '))}&access_type=offline&prompt=consent&state=${oauthState}`;
      window.location.href = authUrl;
    } finally {
      setLoading(false);
    }
  };

  const handleDevLogin = async () => {
    setLoading(true);
    try {
      const res = await authApi.devLogin();
      setToken(res.access_token);
      dispatch({ type: 'LOGIN', user: res.user });
      toast(`Signed in as ${res.user.full_name || res.user.email}`, 'success', '✓');
    } catch (err: any) {
      toast(err?.message || 'Demo sign-in failed — check API connection', 'error', '✗');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', padding: 16, gap: 24 }}>
      <header className="topbar" style={{ position: 'sticky', top: 16, margin: '0 auto', display: 'flex' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div className="sidebar-logo-icon">
            <SparklesIcon size={18} />
          </div>
          <div>
            <div className="topbar-title">Executive Prep</div>
            <div className="topbar-subtitle">Autonomous Meeting Intelligence</div>
          </div>
        </div>

        <button type="button" className="theme-toggle-btn" onClick={() => dispatch({ type: 'TOGGLE_THEME' })}>
          {state.theme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
          <span>{state.theme === 'dark' ? 'Light' : 'Dark'}</span>
        </button>
      </header>

      <div
        style={{
          maxWidth: 1140,
          width: '100%',
          margin: '0 auto',
          padding: '16px 8px 48px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))',
          gap: 32,
          alignItems: 'center',
        }}
      >
        {/* Left: Calm Hero Intro */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <span className="badge badge-indigo" style={{ alignSelf: 'flex-start' }}>
            ✦ Groq · OpenClaw · Hindsight Memory
          </span>

          <h1 style={{ fontSize: 36, fontWeight: 800, lineHeight: 1.2, margin: 0 }}>
            Walk into every meeting calm, briefed, and two steps ahead.
          </h1>

          <p style={{ fontSize: 16, color: 'var(--text-secondary)', margin: 0 }}>
            Automated 60-second dossiers before calls, a live microphone co-pilot during calls, and human-approved follow-ups afterward.
          </p>

          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <ExecDuo pose="briefing" size={140} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span className="badge badge-ready">✓ Human-in-the-loop approvals</span>
              <span className="badge badge-indigo">🎙️ Live mic &amp; Whisper riffing</span>
              <span className="badge badge-warning">🤖 Consent-gated OpenClaw</span>
            </div>
          </div>
        </div>

        {/* Right: Sign-In Clay Card */}
        <Card style={{ padding: 32 }}>
          <div style={{ textAlign: 'center' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 22, fontWeight: 800 }}>Sign in to Workspace</h2>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', margin: 0 }}>
              Connect Google Workspace or launch with the Demo Executive account.
            </p>
          </div>

          <label className="clay-well" style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', fontSize: 14 }}>
            <input
              type="checkbox"
              checked={includeCalendar}
              onChange={e => setIncludeCalendar(e.target.checked)}
              style={{ width: 20, height: 20, accentColor: 'var(--accent)', flexShrink: 0 }}
            />
            <span>Include Calendar &amp; Docs permissions (Recommended)</span>
          </label>

          <Button variant="primary" loading={loading} onClick={handleGoogleSignIn} style={{ width: '100%' }}>
            Sign in with Google
          </Button>

          <Button variant="secondary" disabled={loading} onClick={handleDevLogin} style={{ width: '100%' }}>
            ✦ Continue with Demo Account
          </Button>

          <div className="clay-well" style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            <strong style={{ color: 'var(--text-primary)' }}>Compliance Invariant:</strong> Follow-up emails remain drafts until approved, and OpenClaw capture requires explicit consent.
          </div>

          <Button variant="ghost" size="sm" onClick={() => setShowOAuthHelp(v => !v)}>
            {showOAuthHelp ? 'Hide Google OAuth Setup ▲' : 'Google OAuth Redirect URI ▼'}
          </Button>

          {showOAuthHelp && (
            <div className="clay-well" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <code style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis' }}>{activeRedirectUri}</code>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  navigator.clipboard.writeText(activeRedirectUri);
                  toast('Copied Redirect URI', 'success', '📋');
                }}
              >
                Copy
              </Button>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
