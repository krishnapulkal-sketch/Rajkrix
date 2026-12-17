import { useState } from 'react';
import { authApi, setToken } from './api';
import { useApp, useToast } from './store';

export default function AuthModal({ onDismiss }: { onDismiss?: () => void }) {
  const { dispatch } = useApp();
  const toast = useToast();
  const [includeCalendar, setIncludeCalendar] = useState(true);
  const [loading, setLoading] = useState(false);
  const [showOAuthHelp, setShowOAuthHelp] = useState(false);

  const activeRedirectUri = `${window.location.origin}/auth/google/callback`;
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

  const handleGoogleSignIn = async () => {
    setLoading(true);
    const redirectUri = activeRedirectUri;
    const state = Math.random().toString(36).substring(2, 15);
    sessionStorage.setItem('oauth_state', state);

    try {
      const res = await authApi.getGoogleAuthUrl(redirectUri, includeCalendar, state);
      if (res.authorization_url) {
        window.location.href = res.authorization_url;
        return;
      }
      throw new Error('Google OAuth authorization URL not configured');
    } catch (err: any) {
      if (!clientId) {
        toast(err?.message || 'Google OAuth not configured; use Demo Sign-In or set GOOGLE_CLIENT_ID', 'error', '✗');
        return;
      }
      toast('Opening Google OAuth consent...', 'info', '🔗');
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
      const authUrl = `https://accounts.google.com/o/oauth2/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scopes.join(' '))}&access_type=offline&prompt=consent&state=${state}`;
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
      onDismiss?.();
    } catch (err: any) {
      toast(err?.message || 'Demo login failed — verify API server is running', 'error', '✗');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyUri = () => {
    navigator.clipboard.writeText(activeRedirectUri);
    toast('Copied Redirect URI to clipboard', 'success', '📋');
  };

  return (
    <div className="cmdk-backdrop" style={{ alignItems: 'center', paddingTop: 16 }}>
      <div className="cmdk-modal" style={{ padding: 32, display: 'flex', flexDirection: 'column', gap: 16, position: 'relative' }}>
        {onDismiss && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onDismiss}
            style={{ position: 'absolute', top: 16, right: 16 }}
            aria-label="Close sign in dialog"
          >
            ✕
          </button>
        )}

        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: 20 }}>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 52,
            height: 52,
            borderRadius: 14,
            background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.2), rgba(139, 92, 246, 0.2))',
            border: '1px solid rgba(99, 102, 241, 0.4)',
            fontSize: 26,
            marginBottom: 12,
          }}>
            ✦
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)' }}>
            Meeting Prep Agent
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
            Autonomous intelligence briefings, reminder tracking & inter-meeting sync
          </div>
        </div>

        {/* OAuth Permissions Disclosure Card */}
        <div style={{
          background: 'var(--surface-subtle)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          padding: 14,
          marginBottom: 16,
          fontSize: 12,
        }}>
          <div style={{ fontWeight: 700, marginBottom: 8, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span>🔒</span> Permissions & Access
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, color: 'var(--text-secondary)' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <span style={{ color: 'var(--success)' }}>✓</span>
              <div>
                <strong style={{ color: 'var(--text-primary)' }}>Identity Profile:</strong> Authenticate account and isolate your tenant database.
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <span style={{ color: includeCalendar ? 'var(--primary)' : 'var(--text-muted)' }}>
                {includeCalendar ? '✓' : '○'}
              </span>
              <div>
                <strong style={{ color: 'var(--text-primary)' }}>Calendar & Documents (Read-Only):</strong> Automatically detect meetings and pull linked agendas to build briefings.
              </div>
            </div>
          </div>

          <label style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginTop: 10,
            paddingTop: 8,
            borderTop: '1px solid var(--border)',
            cursor: 'pointer',
            fontWeight: 600,
            color: 'var(--text-primary)',
          }}>
            <input
              type="checkbox"
              checked={includeCalendar}
              onChange={e => setIncludeCalendar(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }}
            />
            <span>Include Calendar & Docs permissions (Recommended)</span>
          </label>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <button
            className="btn btn-primary"
            onClick={handleGoogleSignIn}
            disabled={loading}
            style={{
              padding: '12px 20px',
              fontSize: 14,
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
            </svg>
            {loading ? 'Connecting...' : 'Sign in with Google'}
          </button>

          <button
            className="btn btn-ghost"
            onClick={handleDevLogin}
            disabled={loading}
            style={{
              padding: '10px 16px',
              fontSize: 13,
              fontWeight: 600,
              border: '1px solid var(--border)',
              borderRadius: 8,
            }}
          >
            ✦ Continue with Demo Account
          </button>

          {/* Privacy & Governance Notice */}
          <div style={{
            background: 'var(--surface-subtle)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '10px 12px',
            fontSize: 11,
            color: 'var(--text-secondary)',
            marginTop: 4,
          }}>
            <div style={{ fontWeight: 600, color: 'var(--text-primary)', marginBottom: 2 }}>
              🛡️ Enterprise Compliance Guardrails
            </div>
            <div>
              Strict Draft-Only invariant enforced for all communications. Two-Party Consent legally required for live attendance and transcription.
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
            <button
              className="btn btn-ghost"
              onClick={() => setShowOAuthHelp(v => !v)}
              style={{ fontSize: 11, color: 'var(--indigo)', padding: '2px 4px' }}
            >
              {showOAuthHelp ? 'Hide Google Cloud Guide ▲' : 'Google OAuth Configuration Guide ▼'}
            </button>
          </div>

          {/* OAuth Troubleshooting & Redirect URI Info */}
          {showOAuthHelp && (
            <div style={{
              background: 'rgba(239, 68, 68, 0.05)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              borderRadius: 8,
              padding: '12px 14px',
              fontSize: 11,
              marginTop: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}>
              <div>
                <strong style={{ color: 'var(--rose)', display: 'block', marginBottom: 2 }}>
                  1. Fix "Error 403: access_denied" (App in Testing Mode)
                </strong>
                <span style={{ color: 'var(--text-secondary)' }}>
                  Google Cloud blocks unapproved accounts when your OAuth consent screen is in Testing mode. Add your Google account under <strong>Test users</strong> in Google Cloud Console → OAuth consent screen.
                </span>
              </div>

              <div>
                <strong style={{ color: 'var(--warning)', display: 'block', marginBottom: 2 }}>
                  2. Fix "Error 400: redirect_uri_mismatch"
                </strong>
                <span style={{ color: 'var(--text-secondary)' }}>
                  Ensure your authorized redirect URI in Google Cloud Credentials includes:
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'var(--surface-subtle)', border: '1px solid var(--border)', padding: '5px 8px', borderRadius: 4, fontFamily: 'var(--font-mono)', fontSize: 10, marginTop: 4 }}>
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{activeRedirectUri}</span>
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={handleCopyUri}
                    style={{ fontSize: 10, padding: '2px 6px', color: 'var(--indigo)' }}
                  >
                    Copy
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
