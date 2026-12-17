// Global state store — reactive state using React context + useReducer
import { createContext, useContext, useReducer, useCallback, useEffect, type Dispatch, type ReactNode } from 'react';
import type { UserProfile } from './api';
import { getStoredUser, setStoredUser, removeToken } from './api';

export type Page =
  | 'dashboard'
  | 'meetings'
  | 'briefing'
  | 'chat'
  | 'live'
  | 'practice'
  | 'contacts'
  | 'projects'
  | 'commitments'
  | 'intelligence'
  | 'integrations'
  | 'settings';

export type ThemeMode = 'light' | 'dark';

export interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
  icon?: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface State {
  page: Page;
  selectedMeetingId: string | null;
  toasts: Toast[];
  syncing: boolean;
  syncLabel: string;
  commandPaletteOpen: boolean;
  spurSeedPrompt: string | null;
  user: UserProfile | null;
  isAuthenticated: boolean;
  theme: ThemeMode;
}

type Action =
  | { type: 'SET_PAGE'; page: Page; meetingId?: string }
  | { type: 'SELECT_MEETING'; id: string }
  | { type: 'ADD_TOAST'; toast: Toast }
  | { type: 'REMOVE_TOAST'; id: string }
  | { type: 'SET_SYNCING'; value: boolean; label?: string }
  | { type: 'SET_COMMAND_PALETTE'; open: boolean }
  | { type: 'LAUNCH_SPUR'; prompt: string; meetingId?: string }
  | { type: 'CLEAR_SPUR_SEED' }
  | { type: 'LOGIN'; user: UserProfile }
  | { type: 'LOGOUT' }
  | { type: 'UPDATE_USER'; user: Partial<UserProfile> }
  | { type: 'SET_THEME'; theme: ThemeMode }
  | { type: 'TOGGLE_THEME' };

const THEME_KEY = 'mpa_theme';

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const saved = localStorage.getItem(THEME_KEY);
  return saved === 'dark' ? 'dark' : 'light';
}

const storedUser = getStoredUser();
const savedPage = typeof window !== 'undefined' ? (localStorage.getItem('mpa_active_page') as Page | null) : null;

const initial: State = {
  page: savedPage || 'briefing',
  selectedMeetingId: null,
  toasts: [],
  syncing: false,
  syncLabel: '',
  commandPaletteOpen: false,
  spurSeedPrompt: null,
  user: storedUser,
  isAuthenticated: !!storedUser || !!localStorage.getItem('mpa_token'),
  theme: getInitialTheme(),
};

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'SET_PAGE':
      if (typeof window !== 'undefined') {
        localStorage.setItem('mpa_active_page', action.page);
      }
      return {
        ...state,
        page: action.page,
        selectedMeetingId: action.meetingId ?? state.selectedMeetingId,
      };
    case 'SELECT_MEETING':
      return { ...state, selectedMeetingId: action.id };
    case 'ADD_TOAST':
      return { ...state, toasts: [...state.toasts.slice(-4), action.toast] };
    case 'REMOVE_TOAST':
      return { ...state, toasts: state.toasts.filter(t => t.id !== action.id) };
    case 'SET_SYNCING':
      return {
        ...state,
        syncing: action.value,
        syncLabel: action.value ? (action.label ?? 'Synchronizing…') : '',
      };
    case 'SET_COMMAND_PALETTE':
      return { ...state, commandPaletteOpen: action.open };
    case 'LAUNCH_SPUR':
      if (typeof window !== 'undefined') {
        localStorage.setItem('mpa_active_page', 'chat');
      }
      return {
        ...state,
        page: 'chat',
        selectedMeetingId: action.meetingId ?? state.selectedMeetingId,
        spurSeedPrompt: action.prompt,
        commandPaletteOpen: false,
      };
    case 'CLEAR_SPUR_SEED':
      return { ...state, spurSeedPrompt: null };
    case 'LOGIN':
      setStoredUser(action.user);
      return { ...state, user: action.user, isAuthenticated: true };
    case 'LOGOUT':
      removeToken();
      return { ...state, user: null, isAuthenticated: false };
    case 'UPDATE_USER': {
      if (!state.user) return state;
      const updated = { ...state.user, ...action.user };
      setStoredUser(updated);
      return { ...state, user: updated };
    }
    case 'SET_THEME':
      if (typeof window !== 'undefined') {
        localStorage.setItem(THEME_KEY, action.theme);
      }
      return { ...state, theme: action.theme };
    case 'TOGGLE_THEME': {
      const next: ThemeMode = state.theme === 'light' ? 'dark' : 'light';
      if (typeof window !== 'undefined') {
        localStorage.setItem(THEME_KEY, next);
      }
      return { ...state, theme: next };
    }
    default:
      return state;
  }
}

const Ctx = createContext<{ state: State; dispatch: Dispatch<Action> } | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = state.theme;
    root.classList.toggle('dark', state.theme === 'dark');
    root.style.colorScheme = state.theme;
  }, [state.theme]);

  return <Ctx.Provider value={{ state, dispatch }}>{children}</Ctx.Provider>;
}

export function useApp() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useApp outside AppProvider');
  return ctx;
}

export interface ToastOptions {
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export function useToast() {
  const { dispatch } = useApp();
  return useCallback(
    (
      message: string,
      type: Toast['type'] = 'info',
      icon = '',
      options?: ToastOptions
    ) => {
      const id = Math.random().toString(36).slice(2);
      dispatch({
        type: 'ADD_TOAST',
        toast: {
          id,
          message,
          type,
          icon,
          actionLabel: options?.actionLabel,
          onAction: options?.onAction,
        },
      });
      setTimeout(
        () => dispatch({ type: 'REMOVE_TOAST', id }),
        options?.durationMs ?? (options?.actionLabel ? 5500 : 4000)
      );
    },
    [dispatch]
  );
}
