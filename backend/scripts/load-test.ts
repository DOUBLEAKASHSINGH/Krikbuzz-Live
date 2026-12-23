import assert from 'node:assert/strict';
import { WebSocket } from 'ws';

const WS_BASE_URL = (process.env['WS_URL'] ?? 'ws://localhost:4000').replace(/\/+$/, '');
const MATCH_ID = process.env['MATCH_ID'] ?? 'demo';
const TOTAL_CLIENTS = 50;
const DISCONNECT_COUNT = 10;
const DISCONNECT_WAIT_MS = 10_000;
const OBSERVE_LIVE_BALLS = 3;
const MAX_P99_MS = 1_000;

interface ClientState {
  id: number;
  ws: WebSocket;
  lastSeq: number;
  receivedSeqs: number[];
  hadResetSinceDisconnect: boolean;
  disconnected: boolean;
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx]!;
}

function connectClient(
  id: number,
  since: number,
  onBall: (clientId: number, seq: number, receivedAt: number) => void,
  onReset: (clientId: number) => void,
): Promise<ClientState> {
  return new Promise((resolve, reject) => {
    const url = `${WS_BASE_URL}/ws?matchId=${encodeURIComponent(MATCH_ID)}&since=${since}`;
    const ws = new WebSocket(url);
    const state: ClientState = {
      id,
      ws,
      lastSeq: since,
      receivedSeqs: [],
      hadResetSinceDisconnect: false,
      disconnected: false,
    };

    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error(`Client ${id} timed out connecting to ${url}`));
    }, 8_000);

    ws.once('open', () => {
      clearTimeout(timer);
      resolve(state);
    });

    ws.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });

    ws.on('message', (raw) => {
      const receivedAt = performance.now();
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }
      if (typeof parsed !== 'object' || parsed === null) {
        return;
      }
      const msg = parsed as { type?: unknown; seq?: unknown };
      if (msg.type === 'match_reset') {
        state.lastSeq = 0;
        state.receivedSeqs = [];
        state.hadResetSinceDisconnect = true;
        onReset(id);
        return;
      }
      if (msg.type === 'ball' && typeof msg.seq === 'number') {
        state.receivedSeqs.push(msg.seq);
        if (msg.seq > state.lastSeq) {
          state.lastSeq = msg.seq;
        }
        onBall(id, msg.seq, receivedAt);
      }
    });
  });
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  console.log(`Connecting ${TOTAL_CLIENTS} WebSocket clients to ${WS_BASE_URL}/ws?matchId=${MATCH_ID}&since=0`);

  const ballArrivals = new Map<number, number[]>();
  const clients: ClientState[] = [];
  let measuringLive = false;
  let liveBallsMeasured = 0;

  const onBall = (_clientId: number, seq: number, receivedAt: number) => {
    if (!measuringLive) {
      return;
    }
    const list = ballArrivals.get(seq) ?? [];
    list.push(receivedAt);
    ballArrivals.set(seq, list);
    if (list.length === TOTAL_CLIENTS) {
      liveBallsMeasured += 1;
    }
  };

  const onReset = () => {
    ballArrivals.clear();
  };

  for (let i = 0; i < TOTAL_CLIENTS; i += 1) {
    const client = await connectClient(i, 0, onBall, onReset);
    clients.push(client);
  }

  // Allow initial DB replay to settle before measuring live fan-out spread.
  await sleep(1_000);
  measuringLive = true;

  console.log(`Waiting for ${OBSERVE_LIVE_BALLS} live balls across all ${TOTAL_CLIENTS} clients...`);
  const waitDeadline = Date.now() + 30_000;
  while (liveBallsMeasured < OBSERVE_LIVE_BALLS && Date.now() < waitDeadline) {
    await sleep(200);
  }
  measuringLive = false;

  const latenciesMs: number[] = [];
  for (const [, times] of ballArrivals.entries()) {
    if (times.length < TOTAL_CLIENTS) {
      continue;
    }
    const first = Math.min(...times);
    for (const arrival of times) {
      latenciesMs.push(arrival - first);
    }
  }

  assert.ok(
    latenciesMs.length >= TOTAL_CLIENTS,
    `Expected at least 1 complete ball across ${TOTAL_CLIENTS} clients (got ${liveBallsMeasured})`,
  );

  const p50 = percentile(latenciesMs, 50);
  const p95 = percentile(latenciesMs, 95);
  const p99 = percentile(latenciesMs, 99);
  console.log(
    `Fan-out latency (${latenciesMs.length} samples): p50=${p50.toFixed(1)}ms p95=${p95.toFixed(1)}ms p99=${p99.toFixed(1)}ms`,
  );
  assert.ok(p99 < MAX_P99_MS, `Expected p99 < ${MAX_P99_MS}ms, got ${p99.toFixed(1)}ms`);

  // Phase 2: Disconnect 10 clients mid-match, wait 10s, reconnect with since=<theirLastSeq>.
  const targets = clients.slice(0, DISCONNECT_COUNT);
  const references = clients.slice(DISCONNECT_COUNT);
  const savedLastSeq = new Map<number, number>();

  for (const client of targets) {
    savedLastSeq.set(client.id, client.lastSeq);
    client.disconnected = true;
    client.ws.close(1000, 'Simulated disconnect');
  }

  console.log(
    `Disconnected ${DISCONNECT_COUNT} clients; waiting ${DISCONNECT_WAIT_MS / 1000}s before reconnecting...`,
  );
  await sleep(DISCONNECT_WAIT_MS);

  const reconnected: ClientState[] = [];
  for (const oldClient of targets) {
    const since = savedLastSeq.get(oldClient.id) ?? 0;
    const fresh = await connectClient(oldClient.id, since, () => undefined, () => undefined);
    reconnected.push(fresh);
  }

  // Wait for replay + catch-up to live reference clients.
  await sleep(2_000);
  const referenceLastSeq = Math.max(...references.map((c) => c.lastSeq));

  for (const client of reconnected) {
    const since = savedLastSeq.get(client.id) ?? 0;

    // Verify strict ascending order with zero duplicates.
    for (let i = 1; i < client.receivedSeqs.length; i += 1) {
      assert.ok(
        client.receivedSeqs[i]! > client.receivedSeqs[i - 1]!,
        `Client ${client.id} received out-of-order or duplicate seq: ${JSON.stringify(
          client.receivedSeqs,
        )}`,
      );
    }

    if (!client.hadResetSinceDisconnect && referenceLastSeq > since) {
      const expectedFirst = since + 1;
      assert.equal(
        client.receivedSeqs[0],
        expectedFirst,
        `Client ${client.id} missed seq ${expectedFirst}; got ${JSON.stringify(client.receivedSeqs)}`,
      );
      assert.ok(
        client.lastSeq >= referenceLastSeq,
        `Client ${client.id} stopped at seq ${client.lastSeq}, expected >= ${referenceLastSeq}`,
      );
    }

    console.log(
      `Client ${client.id} reconnected since=${since} -> replayed/caught up ${client.receivedSeqs.length} balls (lastSeq=${client.lastSeq})`,
    );
  }

  for (const client of [...references, ...reconnected]) {
    client.ws.close(1000, 'Load test complete');
  }

  console.log('LOAD_AND_RECONNECT_TEST_PASSED');
}

main().catch((error: unknown) => {
  console.error('LOAD_AND_RECONNECT_TEST_FAILED:', error);
  process.exitCode = 1;
});
