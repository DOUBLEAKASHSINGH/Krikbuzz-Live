import { useCallback, useState } from 'react';
import { login as apiLogin, signup as apiSignup } from '../lib/api';
import { clearStoredSession, loadStoredSession, saveStoredSession } from '../lib/auth-storage';
import type { AuthUser } from '../types/match';

export interface AuthState {
  token: string | null;
  user: AuthUser | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, password: string, name: string) => Promise<void>;
  logout: () => void;
}

export function useAuth(): AuthState {
  const [session, setSession] = useState(() => loadStoredSession());

  const login = useCallback(async (email: string, password: string) => {
    const response = await apiLogin({ email, password });
    saveStoredSession(response);
    setSession(response);
  }, []);

  const signup = useCallback(async (email: string, password: string, name: string) => {
    const response = await apiSignup({ email, password, name });
    saveStoredSession(response);
    setSession(response);
  }, []);

  const logout = useCallback(() => {
    clearStoredSession();
    setSession(null);
  }, []);

  return {
    token: session?.token ?? null,
    user: session?.user ?? null,
    isAuthenticated: session !== null,
    login,
    signup,
    logout,
  };
}
