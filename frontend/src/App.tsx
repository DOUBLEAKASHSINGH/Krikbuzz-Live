import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchHealth, getWebSocketUrl } from './lib/api';
import type { HealthCheckState, WsConnectionState } from './types/api';

interface WsIncomingMessage {
  type?: unknown;
  instanceId?: unknown;
  timestamp?: unknown;
}

function parseWsMessage(raw: unknown): WsIncomingMessage | null {
  if (typeof raw !== 'string') {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? (parsed as WsIncomingMessage) : null;
  } catch {
    return null;
  }
}

export function App() {
  const [health, setHealth] = useState<HealthCheckState>({ phase: 'loading' });
  const [wsState, setWsState] = useState<WsConnectionState>({ status: 'connecting' });
  const socketRef = useRef<WebSocket | null>(null);

  const checkHealth = useCallback(async (signal?: AbortSignal) => {
    setHealth({ phase: 'loading' });
    const startedAt = performance.now();
    try {
      await fetchHealth(signal);
      if (signal?.aborted) {
        return;
      }
      setHealth({
        phase: 'ok',
        latencyMs: Math.max(1, Math.round(performance.now() - startedAt)),
        checkedAt: new Date().toLocaleTimeString(),
      });
    } catch (error) {
      if (signal?.aborted) {
        return;
      }
      setHealth({
        phase: 'error',
        message: error instanceof Error ? error.message : 'Unable to reach backend API',
        checkedAt: new Date().toLocaleTimeString(),
      });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void checkHealth(controller.signal);
    return () => {
      controller.abort();
    };
  }, [checkHealth]);

  useEffect(() => {
    const socket = new WebSocket(getWebSocketUrl());
    socketRef.current = socket;

    socket.addEventListener('open', () => {
      setWsState((prev) =>
        prev.status === 'open' ? prev : { status: 'open', instanceId: null, lastPongAt: null },
      );
    });

    socket.addEventListener('message', (event) => {
      const payload = parseWsMessage(event.data);
      if (!payload) {
        return;
      }
      if (payload.type === 'connected') {
        setWsState((prev) => ({
          status: 'open',
          instanceId: typeof payload.instanceId === 'string' ? payload.instanceId : null,
          lastPongAt: prev.status === 'open' ? prev.lastPongAt : null,
        }));
      } else if (payload.type === 'pong') {
        setWsState((prev) => ({
          status: 'open',
          instanceId: prev.status === 'open' ? prev.instanceId : null,
          lastPongAt: new Date().toLocaleTimeString(),
        }));
      }
    });

    socket.addEventListener('error', () => {
      setWsState({ status: 'error' });
    });

    socket.addEventListener('close', () => {
      setWsState({ status: 'closed' });
    });

    return () => {
      socketRef.current = null;
      socket.close();
    };
  }, []);

  const handleSendPing = () => {
    const socket = socketRef.current;
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: 'ping' }));
    }
  };

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="site-header sticky top-0 z-10 shadow-sm">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-emerald-400/20 ring-1 ring-emerald-300/40">
              <svg
                viewBox="0 0 24 24"
                className="h-5 w-5 text-emerald-200"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M8.5 4.2c1.8 3.2 1.8 12.4 0 15.6" strokeDasharray="2 2" />
                <path d="M15.5 4.2c-1.8 3.2-1.8 12.4 0 15.6" strokeDasharray="2 2" />
              </svg>
            </span>
            <span className="text-base font-semibold tracking-tight">Krikbuzz Live</span>
          </div>

          <span className="rounded-full bg-emerald-950/60 px-3 py-1 text-xs font-medium text-emerald-100 ring-1 ring-emerald-300/25">
            Native WS &bull; TypeScript
          </span>
        </div>
      </header>

      <main className="page-shell mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 pt-6">
        <section className="surface-card rounded-2xl p-5 sm:p-6">
          <p className="text-muted text-xs font-semibold tracking-wider uppercase">
            Monorepo Initialized
          </p>
          <h1 className="hero-title mt-2 font-bold tracking-tight">
            Real-time cricket scores, built for speed.
          </h1>
          <p className="text-muted mt-3 max-w-prose text-sm leading-relaxed sm:text-base">
            The backend API, native WebSocket hub, Prisma PostgreSQL layer, Redis client, and
            mobile-first React shell are wired up and ready for live scoring modules.
          </p>
        </section>

        <section className="status-grid-container" aria-label="Service status">
          <h2 className="mb-3 text-lg font-semibold tracking-tight">Live Connectivity</h2>
          <div className="status-grid">
            <article className="surface-card flex flex-col justify-between gap-4 rounded-2xl p-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">API Health</h3>
                  {health.phase === 'loading' && (
                    <span className="badge-warn rounded-full px-2.5 py-0.5 text-xs font-medium">
                      Checking
                    </span>
                  )}
                  {health.phase === 'ok' && (
                    <span className="badge-ok rounded-full px-2.5 py-0.5 text-xs font-medium">
                      Online
                    </span>
                  )}
                  {health.phase === 'error' && (
                    <span className="badge-err rounded-full px-2.5 py-0.5 text-xs font-medium">
                      Offline
                    </span>
                  )}
                </div>

                <p className="text-muted mt-2 text-sm">
                  Endpoint: <code>GET /api/health</code>
                </p>

                <p className="mt-2 text-sm" role="status" aria-live="polite">
                  {health.phase === 'loading' && 'Contacting backend server...'}
                  {health.phase === 'ok' &&
                    `Responded ok in ${health.latencyMs} ms at ${health.checkedAt}.`}
                  {health.phase === 'error' && `${health.message} (${health.checkedAt}).`}
                </p>
              </div>

              <button
                type="button"
                onClick={() => void checkHealth()}
                disabled={health.phase === 'loading'}
                className="btn-primary inline-flex w-full cursor-pointer items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
              >
                {health.phase === 'loading' ? 'Checking...' : 'Check health'}
              </button>
            </article>

            <article className="surface-card flex flex-col justify-between gap-4 rounded-2xl p-5">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold">WebSocket Stream</h3>
                  {wsState.status === 'connecting' && (
                    <span className="badge-warn rounded-full px-2.5 py-0.5 text-xs font-medium">
                      Connecting
                    </span>
                  )}
                  {wsState.status === 'open' && (
                    <span className="badge-ok rounded-full px-2.5 py-0.5 text-xs font-medium">
                      Connected
                    </span>
                  )}
                  {(wsState.status === 'closed' || wsState.status === 'error') && (
                    <span className="badge-err rounded-full px-2.5 py-0.5 text-xs font-medium">
                      Disconnected
                    </span>
                  )}
                </div>

                <p className="text-muted mt-2 text-sm">
                  Channel: <code>/ws</code>
                </p>

                <p className="mt-2 text-sm" role="status" aria-live="polite">
                  {wsState.status === 'connecting' && 'Opening native WebSocket connection...'}
                  {wsState.status === 'open' &&
                    `Node: ${wsState.instanceId ?? 'connecting'}${
                      wsState.lastPongAt ? ` · Last pong ${wsState.lastPongAt}` : ''
                    }`}
                  {wsState.status === 'closed' && 'Connection closed. Start backend to connect.'}
                  {wsState.status === 'error' && 'WebSocket connection error.'}
                </p>
              </div>

              <button
                type="button"
                onClick={handleSendPing}
                disabled={wsState.status !== 'open'}
                className="btn-secondary inline-flex w-full cursor-pointer items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
              >
                Send ping
              </button>
            </article>
          </div>
        </section>

        <section className="surface-card rounded-2xl p-5" aria-labelledby="stack-heading">
          <h2 id="stack-heading" className="text-lg font-semibold tracking-tight">
            Workspace Stack
          </h2>
          <dl className="mt-3 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <div className="surface-muted rounded-xl p-3">
              <dt className="text-muted text-xs font-medium uppercase">Backend</dt>
              <dd className="mt-1 font-medium">
                Express, native <code>ws</code>, Prisma, ioredis, Zod, JWT
              </dd>
            </div>
            <div className="surface-muted rounded-xl p-3">
              <dt className="text-muted text-xs font-medium uppercase">Frontend</dt>
              <dd className="mt-1 font-medium">Vite, React, TypeScript, Tailwind CSS</dd>
            </div>
            <div className="surface-muted rounded-xl p-3">
              <dt className="text-muted text-xs font-medium uppercase">PostgreSQL</dt>
              <dd className="mt-1 font-medium">
                <code>postgres:16-alpine</code> via Docker Compose
              </dd>
            </div>
            <div className="surface-muted rounded-xl p-3">
              <dt className="text-muted text-xs font-medium uppercase">Redis</dt>
              <dd className="mt-1 font-medium">
                <code>redis:7-alpine</code> via Docker Compose
              </dd>
            </div>
          </dl>
        </section>
      </main>

      <footer className="page-shell border-t border-[var(--border-subtle)] py-4 text-center text-xs text-[var(--text-secondary)]">
        Krikbuzz Live &bull; Starter Monorepo
      </footer>
    </div>
  );
}
