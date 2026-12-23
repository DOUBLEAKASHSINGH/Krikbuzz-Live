import type { AuthUser } from '../types/match';

const TOKEN_KEY = 'krikbuzz_auth_token';
const USER_KEY = 'krikbuzz_auth_user';

export interface StoredSession {
  token: string;
  user: AuthUser;
}

function isAuthUser(value: unknown): value is AuthUser {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.email === 'string' &&
    typeof candidate.name === 'string' &&
    (candidate.role === 'fan' || candidate.role === 'admin')
  );
}

export function loadStoredSession(): StoredSession | null {
  try {
    const token = window.localStorage.getItem(TOKEN_KEY);
    const rawUser = window.localStorage.getItem(USER_KEY);
    if (!token || !rawUser) {
      return null;
    }
    const parsed: unknown = JSON.parse(rawUser);
    if (!isAuthUser(parsed)) {
      clearStoredSession();
      return null;
    }
    return { token, user: parsed };
  } catch {
    return null;
  }
}

export function saveStoredSession(session: StoredSession): void {
  try {
    window.localStorage.setItem(TOKEN_KEY, session.token);
    window.localStorage.setItem(USER_KEY, JSON.stringify(session.user));
  } catch {
    // Ignore storage quota or private browsing errors cleanly.
  }
}

export function clearStoredSession(): void {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
    window.localStorage.removeItem(USER_KEY);
  } catch {
    // Ignore storage errors cleanly.
  }
}
