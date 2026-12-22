import type { HealthResponse } from '../types/api';

function normalizeBaseUrl(rawUrl: string | undefined): string {
  if (!rawUrl) {
    return '';
  }
  return rawUrl.trim().replace(/\/+$/, '');
}

const apiBaseUrl = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL);

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(`${apiBaseUrl}/api/health`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
    signal,
  });

  if (!response.ok) {
    throw new Error(`Health check returned HTTP ${response.status}`);
  }

  const data: unknown = await response.json();
  if (
    typeof data === 'object' &&
    data !== null &&
    'status' in data &&
    (data as { status: unknown }).status === 'ok'
  ) {
    return { status: 'ok' };
  }

  throw new Error('Unexpected health check response payload');
}

export function getWebSocketUrl(): string {
  const configuredUrl = import.meta.env.VITE_WS_URL?.trim();
  if (configuredUrl) {
    return configuredUrl;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
