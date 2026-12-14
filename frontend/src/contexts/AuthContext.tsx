import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { AuthUser } from '../types';
import { useTheme } from './ThemeContext';
import { useI18n } from '../i18n';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  usingDefaultPassword: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  usingDefaultPassword: false,
  login: async () => undefined,
  logout: async () => undefined,
  refreshUser: async () => undefined,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [usingDefaultPassword, setUsingDefaultPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const { setTheme } = useTheme();
  const { setLanguage } = useI18n();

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
    try {
      const res = await api.me();
      setUser(res.user);
      setUsingDefaultPassword(res.usingDefaultPassword);
      await syncSettingsFromServer();
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [syncSettingsFromServer]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = async (username: string, password: string) => {
    const res = await api.login(username, password);
    setUser(res.user);
    setUsingDefaultPassword(res.usingDefaultPassword);
    await syncSettingsFromServer();
  };

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, usingDefaultPassword, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
