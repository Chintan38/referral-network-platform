'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api } from './api-client';
import type { Me, UiExtensions, VerifyResponse } from './types';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthState {
  status: Status;
  me: Me | null;
  extensions: UiExtensions | null;
  /** Stores the result of POST /v1/auth/otp/verify. */
  completeSignIn(result: VerifyResponse): Promise<void>;
  signOut(): Promise<void>;
  /** Reloads the current user and UI extensions (after profile or role changes). */
  reload(): Promise<void>;
  can(permission: string): boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const [extensions, setExtensions] = useState<UiExtensions | null>(null);

  const clear = useCallback(() => {
    api.setAccessToken(null);
    setMe(null);
    setExtensions(null);
    setStatus('anonymous');
  }, []);

  const load = useCallback(async () => {
    const [user, ui] = await Promise.all([
      api.get<Me>('/v1/me'),
      api.get<UiExtensions>('/v1/ui/extensions'),
    ]);
    setMe(user);
    setExtensions(ui);
    setStatus('authenticated');
  }, []);

  useEffect(() => {
    api.onSessionLost = clear;
    let cancelled = false;
    api
      .refresh()
      .then(async (ok) => {
        if (cancelled) return;
        if (ok) await load();
        else clear();
      })
      .catch(() => {
        if (!cancelled) clear();
      });
    return () => {
      cancelled = true;
      api.onSessionLost = null;
    };
  }, [clear, load]);

  const completeSignIn = useCallback(
    async (result: VerifyResponse) => {
      api.setAccessToken(result.accessToken);
      setMe(result.user);
      await load();
    },
    [load],
  );

  const signOut = useCallback(async () => {
    try {
      await api.post('/v1/auth/logout', undefined, { auth: false });
    } finally {
      clear();
    }
  }, [clear]);

  const value = useMemo<AuthState>(
    () => ({
      status,
      me,
      extensions,
      completeSignIn,
      signOut,
      reload: load,
      can: (permission: string) => Boolean(me?.permissions.includes(permission)),
    }),
    [status, me, extensions, completeSignIn, signOut, load],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
