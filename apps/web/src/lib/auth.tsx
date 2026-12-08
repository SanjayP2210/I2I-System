import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, endSession, setUnauthorizedHandler, tokenStore } from './api';
import { Profile } from './types';

interface AuthState {
  user: Profile | null;
  /** True until the stored token (if any) has been checked against /auth/me. */
  loading: boolean;
  login: (tenant: string, username: string, password: string) => Promise<Profile>;
  logout: () => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [user, setUser] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    endSession();
    setUser(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!tokenStore.get() && !tokenStore.refresh()) { setLoading(false); return; }
    api<Profile>('/auth/me')
      .then(setUser)
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false));
  }, [logout]);

  const login = useCallback(async (tenant: string, username: string, password: string) => {
    const res = await api<{ accessToken: string; refreshToken: string }>('/auth/login', { method: 'POST', json: { tenant, username, password } });
    tokenStore.set(res);
    const profile = await api<Profile>('/auth/me');
    setUser(profile);
    return profile;
  }, []);

  const value = useMemo(() => ({ user, loading, login, logout }), [user, loading, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
