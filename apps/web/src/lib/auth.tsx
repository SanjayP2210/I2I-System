import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, contextStore, endSession, setContextLostHandler, setUnauthorizedHandler, tokenStore, browserDeviceId } from './api';
import { Profile } from './types';
import { canSkipChoice, defaultChoice } from './workContext';

interface AuthState {
  user: Profile | null;
  /** True until the stored token (if any) has been checked against /auth/me. */
  loading: boolean;
  login: (tenant: string, username: string, password: string) => Promise<Profile>;
  logout: () => void;
  /** Sets the branch and year of this tab (codes); the server checks them and the profile is reloaded. */
  chooseContext: (branch: string, fy: string) => Promise<Profile>;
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

  // The stored branch or year was refused (taken away, deactivated): reload the profile; the user chooses again.
  const reload = useCallback(() => { api<Profile>('/auth/me').then(setUser).catch(() => {}); }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    setContextLostHandler(reload);
    if (!tokenStore.get() && !tokenStore.refresh()) { setLoading(false); return; }
    api<Profile>('/auth/me')
      .then(setUser)
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false));
  }, [logout, reload]);

  const login = useCallback(async (tenant: string, username: string, password: string) => {
    const res = await api<{ accessToken: string; refreshToken: string }>('/auth/login', { method: 'POST', json: { tenant, username, password, deviceId: browserDeviceId() } });
    contextStore.clear(); // never inherit the branch of whoever used this tab before
    tokenStore.set(res);
    let profile = await api<Profile>('/auth/me');
    if (canSkipChoice(profile.branches, profile.financialYears)) {
      const d = defaultChoice(profile.branches, profile.financialYears);
      contextStore.set({ branch: d.branch!, fy: d.fy! });
      profile = await api<Profile>('/auth/me');
    }
    setUser(profile);
    return profile;
  }, []);

  const chooseContext = useCallback(async (branch: string, fy: string) => {
    contextStore.set({ branch, fy });
    try {
      const profile = await api<Profile>('/auth/me');
      setUser(profile);
      return profile;
    } catch (e) {
      contextStore.clear();
      throw e;
    }
  }, []);

  const value = useMemo(() => ({ user, loading, login, logout, chooseContext }), [user, loading, login, logout, chooseContext]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
