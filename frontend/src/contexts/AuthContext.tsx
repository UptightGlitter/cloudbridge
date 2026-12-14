import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { clearAllOfflineCache } from '../lib/offlineCache';
import type { AuthUser } from '../types';
import { useTheme } from './ThemeContext';
import { useNetwork } from './NetworkContext';
import { useI18n } from '../i18n';

const CACHED_USER_STORAGE_KEY = 'cb-cached-user';

function readCachedUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(CACHED_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthUser;
    if (parsed && typeof parsed.username === 'string') return parsed;
    return null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: AuthUser | null): void {
  try {
    if (user) {
      localStorage.setItem(CACHED_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(CACHED_USER_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  sessionVerified: boolean;
  offlineShell: boolean;
  usingDefaultPassword: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  sessionVerified: false,
  offlineShell: false,
  usingDefaultPassword: false,
  login: async () => undefined,
  logout: async () => undefined,
  refreshUser: async () => undefined,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionVerified, setSessionVerified] = useState(false);
  const [offlineShell, setOfflineShell] = useState(false);
  const [usingDefaultPassword, setUsingDefaultPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const { setTheme } = useTheme();
  const { setLanguage } = useI18n();
  const { reconnectTick } = useNetwork();

  const syncSettingsFromServer = useCallback(async () => {
    try {
      const { settings } = await api.getSettings();
      setTheme(settings.theme);
      setLanguage(settings.language);
    } catch {
      // ignore if unavailable
    }
  }, [setLanguage, setTheme]);

  const refreshUser = useCallback(async () => {
    // Fast path when device is completely offline: skip waiting and open cached shell immediately
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const cached = readCachedUser();
      setUser((prev) => prev ?? cached ?? { id: 0, username: 'offline' });
      setSessionVerified(false);
      setOfflineShell(true);
      setLoading(false);
      return;
    }

    try {
      const res = await api.me();
      setUser(res.user);
      writeCachedUser(res.user);
      setSessionVerified(true);
      setOfflineShell(false);
      setUsingDefaultPassword(res.usingDefaultPassword);
      await syncSettingsFromServer();
    } catch (err) {
      // ONLY a real 401 sends the user to LoginPage.
      // Network failures or unreachable upstream open the offline app shell instead.
      if (err instanceof ApiError && err.status === 401) {
        setUser(null);
        writeCachedUser(null);
        setSessionVerified(false);
        setOfflineShell(false);
      } else {
        const cached = readCachedUser();
        setUser((prev) => prev ?? cached ?? { id: 0, username: 'offline' });
        setSessionVerified(false);
        setOfflineShell(true);
      }
    } finally {
      setLoading(false);
    }
  }, [syncSettingsFromServer]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  // Automatically re-verify session when connectivity returns
  useEffect(() => {
    if (reconnectTick > 0) {
      void refreshUser();
    }
  }, [reconnectTick, refreshUser]);

  const login = async (username: string, password: string) => {
    const res = await api.login(username, password);
    setUser(res.user);
    writeCachedUser(res.user);
    setSessionVerified(true);
    setOfflineShell(false);
    setUsingDefaultPassword(res.usingDefaultPassword);
    await syncSettingsFromServer();
  };

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
      writeCachedUser(null);
      setSessionVerified(false);
      setOfflineShell(false);
      await clearAllOfflineCache();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        sessionVerified,
        offlineShell,
        usingDefaultPassword,
        login,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
