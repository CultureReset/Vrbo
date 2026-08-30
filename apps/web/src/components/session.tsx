'use client';

/**
 * Session context.
 *
 * One `/auth/me` call on mount, shared by every component that needs to know
 * who is signed in, which partner accounts they can act on, and their unread
 * badge counts. Refreshed explicitly after any action that changes those.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';

export type SessionUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  avatarUrl: string | null;
  roles: string[];
  currency: string;
  createdAt: string;
  identityVerifiedAt: string | null;
};

export type SessionAccount = {
  id: string;
  displayName: string;
  type: string;
  status: string;
  onboardingStatus: string;
  onboardingStep: string;
  role: string;
  scopedPropertyIds: string[];
};

export type SessionState = {
  user: SessionUser | null;
  accounts: SessionAccount[];
  unread: { traveler: number; host: number };
  /** The partner account the host UI is currently acting on. */
  activeAccount: SessionAccount | null;
  setActiveAccountId(id: string): void;
  loading: boolean;
  refresh(): Promise<void>;
  signOut(): Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

const ACTIVE_ACCOUNT_KEY = 'vrbo.activeAccount';

type MeResponse = {
  user: SessionUser | null;
  accounts: SessionAccount[];
  unread: { traveler: number; host: number };
};

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<MeResponse>({ user: null, accounts: [], unread: { traveler: 0, host: 0 } });
  const [activeAccountId, setActiveId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api.get<MeResponse>('/auth/me');
      setState(me);
    } catch {
      // A failed bootstrap means signed out, not broken.
      setState({ user: null, accounts: [], unread: { traveler: 0, host: 0 } });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    try {
      const stored = localStorage.getItem(ACTIVE_ACCOUNT_KEY);
      if (stored) setActiveId(stored);
    } catch {
      // Private browsing can throw on storage access; the default is fine.
    }
  }, [refresh]);

  const setActiveAccountId = useCallback((id: string) => {
    setActiveId(id);
    try {
      localStorage.setItem(ACTIVE_ACCOUNT_KEY, id);
    } catch {
      /* non-fatal */
    }
  }, []);

  const signOut = useCallback(async () => {
    await api.post('/auth/logout');
    setState({ user: null, accounts: [], unread: { traveler: 0, host: 0 } });
    window.location.href = '/';
  }, []);

  const value = useMemo<SessionState>(() => {
    const activeAccount =
      state.accounts.find((a) => a.id === activeAccountId) ?? state.accounts[0] ?? null;
    return {
      ...state,
      activeAccount,
      setActiveAccountId,
      loading,
      refresh,
      signOut,
    };
  }, [state, activeAccountId, loading, refresh, setActiveAccountId, signOut]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside <SessionProvider>');
  return ctx;
}

/** Appends `?accountId=` so partner endpoints act on the chosen account. */
export function withAccount(path: string, accountId: string | undefined): string {
  if (!accountId) return path;
  return path.includes('?') ? `${path}&accountId=${accountId}` : `${path}?accountId=${accountId}`;
}
