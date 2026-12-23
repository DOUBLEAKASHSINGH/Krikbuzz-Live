import type { HealthResponse } from '../types/api';
import type {
  AuthResponse,
  ChatMessage,
  LeaderboardEntry,
  MatchSummary,
  PredictionBucket,
  PredictionRecord,
} from '../types/match';

function normalizeBaseUrl(rawUrl: string | undefined): string {
  if (!rawUrl) {
    return '';
  }
  return rawUrl.trim().replace(/\/+$/, '');
}

const apiBaseUrl = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL);

export class ApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly reason?: string;

  constructor(status: number, message: string, options?: { code?: string; reason?: string }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = options?.code;
    this.reason = options?.reason;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
}

async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const obj = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
    const message =
      (typeof obj?.message === 'string' && obj.message) ||
      (typeof obj?.error === 'string' && obj.error) ||
      `Request failed with HTTP ${response.status}`;
    const code = typeof obj?.error === 'string' ? obj.error : undefined;
    const reason = typeof obj?.reason === 'string' ? obj.reason : undefined;
    throw new ApiError(response.status, message, { code, reason });
  }

  return parsed as T;
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiRequest<HealthResponse>('/api/health', { signal });
}

export async function signup(payload: {
  email: string;
  password: string;
  name: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/signup', {
    method: 'POST',
    body: payload,
  });
}

export async function login(payload: { email: string; password: string }): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/auth/login', {
    method: 'POST',
    body: payload,
  });
}

export async function fetchMatches(signal?: AbortSignal): Promise<MatchSummary[]> {
  const data = await apiRequest<{ matches: MatchSummary[] }>('/api/matches', { signal });
  return Array.isArray(data?.matches) ? data.matches : [];
}

export async function fetchLeaderboard(
  matchId: string,
  signal?: AbortSignal,
): Promise<LeaderboardEntry[]> {
  const data = await apiRequest<{ leaderboard: LeaderboardEntry[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
    { signal },
  );
  return Array.isArray(data?.leaderboard) ? data.leaderboard : [];
}

export async function submitPrediction(
  matchId: string,
  payload: { innings: number; over: number; bucket: PredictionBucket },
  token: string,
): Promise<PredictionRecord> {
  const data = await apiRequest<{ prediction: PredictionRecord }>(
    `/api/matches/${encodeURIComponent(matchId)}/predictions`,
    {
      method: 'POST',
      body: payload,
      token,
    },
  );
  return data.prediction;
}

export async function fetchChatHistory(
  matchId: string,
  signal?: AbortSignal,
): Promise<ChatMessage[]> {
  const data = await apiRequest<{ messages: ChatMessage[] }>(
    `/api/matches/${encodeURIComponent(matchId)}/chat`,
    { signal },
  );
  return Array.isArray(data?.messages) ? data.messages : [];
}

export async function sendChatMessage(
  matchId: string,
  text: string,
  token: string,
): Promise<ChatMessage> {
  const data = await apiRequest<{ message: ChatMessage }>(
    `/api/matches/${encodeURIComponent(matchId)}/chat`,
    {
      method: 'POST',
      body: { text },
      token,
    },
  );
  return data.message;
}

export interface AskMatchResponse {
  answer: string;
  citations?: string[];
}

export async function askMatch(
  matchId: string,
  question: string,
  token?: string | null,
): Promise<AskMatchResponse> {
  return apiRequest<AskMatchResponse>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
    method: 'POST',
    body: { question },
    token,
  });
}

export function getWebSocketUrl(matchId: string, since: number): string {
  const configured = import.meta.env.VITE_WS_URL?.trim();
  const baseUrl = configured
    ? configured
    : `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/ws`;

  const url = new URL(baseUrl, window.location.href);
  url.searchParams.set('matchId', matchId);
  url.searchParams.set('since', String(Math.max(0, Math.floor(since))));
  return url.toString();
}
