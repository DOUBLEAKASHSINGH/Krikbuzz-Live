export interface HealthResponse {
  status: 'ok';
}

export type HealthCheckState =
  | { phase: 'loading' }
  | { phase: 'ok'; latencyMs: number; checkedAt: string }
  | { phase: 'error'; message: string; checkedAt: string };

export type WsConnectionState =
  | { status: 'connecting' }
  | { status: 'open'; instanceId: string | null; lastPongAt: string | null }
  | { status: 'closed' }
  | { status: 'error' };
