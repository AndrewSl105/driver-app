import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, HttpError, NetworkError, setSimulateOffline } from '../data/api';
import { storage } from '../data/storage';
import type { Session } from '../domain/types';

interface AuthValue {
  /** undefined while the stored session is being read */
  session: Session | null | undefined;
  login: (identifier: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    storage.loadSession().then(setSession);
  }, []);

  const login = useCallback(async (identifier: string, password: string) => {
    try {
      const s = await api.login(identifier, password);
      await storage.saveSession(s);
      setSession(s);
    } catch (err) {
      if (err instanceof HttpError && err.status === 401) throw new Error('Wrong phone/email or password.');
      if (err instanceof NetworkError) throw new Error("Can't reach the server. Check your connection and try again.");
      throw new Error('Something went wrong. Please try again.');
    }
  }, []);

  const logout = useCallback(async () => {
    setSimulateOffline(false); // otherwise the debug switch would make logging back in impossible
    await storage.clearSession();
    setSession(null);
  }, []);

  const value = useMemo(() => ({ session, login, logout }), [session, login, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
