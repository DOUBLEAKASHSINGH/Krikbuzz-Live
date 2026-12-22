import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { Ball } from '../generated/prisma/client.js';
import {
  formatBallMessage,
  onMatchMessage,
  type SerializedMatchMessage,
  type WsBroadcastMessage,
} from '../lib/events.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';

const HEARTBEAT_INTERVAL_MS = 30_000;
const MAX_BUFFER_SIZE = 1_000;
const DEFAULT_MATCH_ID = 'demo';

const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping') }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

type ControlMessage =
  | { type: 'connected'; matchId: string; instanceId: string; since: number; timestamp: string }
  | { type: 'pong'; timestamp: string }
  | { type: 'error'; message: string };

type ClientMode = 'BUFFERING' | 'LIVE';

interface BufferedEvent {
  serialized: string;
  eventType: string;
  seq?: number;
}

interface RoomClient {
  socket: WebSocket;
  matchId: string;
  mode: ClientMode;
  lastSentSeq: number;
  buffer: BufferedEvent[];
  isAlive: boolean;
  closed: boolean;
}

export interface WebSocketHubDeps {
  findBallsSince?: (matchId: string, since: number) => Promise<Ball[]>;
}

export interface WebSocketHub {
  wss: WebSocketServer;
  broadcast: (matchId: string, message: WsBroadcastMessage) => void;
  broadcastSerialized: (envelope: SerializedMatchMessage) => void;
  getClientCount: (matchId?: string) => number;
  close: () => Promise<void>;
}

function rawDataToString(data: RawData): string {
  if (typeof data === 'string') {
    return data;
  }
  if (Buffer.isBuffer(data)) {
    return data.toString('utf8');
  }
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }
  return Buffer.from(data).toString('utf8');
}

function sendControl(socket: WebSocket, message: ControlMessage): void {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function sendRaw(socket: WebSocket, serialized: string): void {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(serialized);
  }
}

function parseUpgradeParams(
  rawUrl: string | undefined,
): { ok: true; matchId: string; since: number } | { ok: false; error: string } {
  const url = new URL(rawUrl ?? '/ws', 'http://localhost');

  const rawMatchId = url.searchParams.get('matchId');
  const matchId = rawMatchId === null ? DEFAULT_MATCH_ID : rawMatchId.trim();
  if (matchId.length === 0 || matchId.length > 100) {
    return { ok: false, error: 'Invalid matchId query parameter' };
  }

  const rawSince = url.searchParams.get('since');
  if (rawSince === null || rawSince.trim().length === 0) {
    return { ok: true, matchId, since: 0 };
  }

  if (!/^\d+$/.test(rawSince.trim())) {
    return { ok: false, error: 'since query parameter must be a non-negative integer' };
  }

  const since = Number(rawSince.trim());
  if (!Number.isSafeInteger(since) || since < 0) {
    return { ok: false, error: 'since query parameter is out of range' };
  }

  return { ok: true, matchId, since };
}

function deliverOrBuffer(client: RoomClient, envelope: BufferedEvent): void {
  if (client.closed || client.socket.readyState !== WebSocket.OPEN) {
    return;
  }

  if (client.mode === 'BUFFERING') {
    if (client.buffer.length >= MAX_BUFFER_SIZE) {
      logger.warn('Closing slow WebSocket client after buffer overflow', {
        matchId: client.matchId,
        bufferSize: client.buffer.length,
      });
      client.socket.close(1013, 'Buffer overflow; please reconnect');
      return;
    }
    client.buffer.push(envelope);
    return;
  }

  if (envelope.eventType === 'match_reset') {
    client.lastSentSeq = 0;
    sendRaw(client.socket, envelope.serialized);
    return;
  }

  if (envelope.eventType === 'ball' && typeof envelope.seq === 'number') {
    if (envelope.seq <= client.lastSentSeq) {
      return;
    }
    client.lastSentSeq = envelope.seq;
  }

  sendRaw(client.socket, envelope.serialized);
}

async function defaultFindBallsSince(matchId: string, since: number): Promise<Ball[]> {
  return prisma.ball.findMany({
    where: {
      matchId,
      seq: { gt: since },
    },
    orderBy: { seq: 'asc' },
  });
}

export function createWebSocketHub(server: HttpServer, deps?: WebSocketHubDeps): WebSocketHub {
  const findBallsSince = deps?.findBallsSince ?? defaultFindBallsSince;
  const wss = new WebSocketServer({ server, path: '/ws' });
  const rooms = new Map<string, Set<RoomClient>>();

  function registerClient(client: RoomClient): void {
    let room = rooms.get(client.matchId);
    if (!room) {
      room = new Set<RoomClient>();
      rooms.set(client.matchId, room);
    }
    room.add(client);
  }

  function unregisterClient(client: RoomClient): void {
    client.closed = true;
    client.buffer.length = 0;
    const room = rooms.get(client.matchId);
    if (!room) {
      return;
    }
    room.delete(client);
    if (room.size === 0) {
      rooms.delete(client.matchId);
    }
  }

  function broadcastSerialized(envelope: SerializedMatchMessage): void {
    const room = rooms.get(envelope.matchId);
    if (!room || room.size === 0) {
      return;
    }

    // Reuse the single pre-serialized JSON string across every client in the room.
    const item: BufferedEvent = {
      serialized: envelope.serialized,
      eventType: envelope.eventType,
      seq: envelope.seq,
    };

    for (const client of room) {
      deliverOrBuffer(client, item);
    }
  }

  function broadcast(matchId: string, message: WsBroadcastMessage): void {
    const serialized = JSON.stringify(message);
    const seq = 'seq' in message && typeof message.seq === 'number' ? message.seq : undefined;
    broadcastSerialized({
      matchId,
      serialized,
      eventType: message.type,
      seq,
    });
  }

  const unsubscribeMessages = onMatchMessage((envelope) => {
    broadcastSerialized(envelope);
  });

  async function replayAndPromote(client: RoomClient, since: number): Promise<void> {
    let replayedBalls: Ball[];
    try {
      replayedBalls = await findBallsSince(client.matchId, since);
    } catch (error) {
      if (client.closed || client.socket.readyState !== WebSocket.OPEN) {
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      logger.error('Failed to replay balls for WebSocket client', {
        matchId: client.matchId,
        since,
        error: message,
      });
      sendControl(client.socket, {
        type: 'error',
        message: 'Failed to replay match history',
      });
      client.socket.close(1011, 'Replay unavailable');
      return;
    }

    if (client.closed || client.socket.readyState !== WebSocket.OPEN) {
      return;
    }

    for (const ball of replayedBalls) {
      if (client.closed || client.socket.readyState !== WebSocket.OPEN) {
        return;
      }
      if (ball.seq <= client.lastSentSeq) {
        continue;
      }
      client.lastSentSeq = ball.seq;
      sendRaw(client.socket, JSON.stringify(formatBallMessage(ball)));
    }

    // Synchronously drain queued live events and promote to LIVE with no await in between.
    while (client.buffer.length > 0) {
      const queued = client.buffer.shift()!;
      if (queued.eventType === 'match_reset') {
        client.lastSentSeq = 0;
        sendRaw(client.socket, queued.serialized);
        continue;
      }
      if (queued.eventType === 'ball' && typeof queued.seq === 'number') {
        if (queued.seq <= client.lastSentSeq) {
          continue;
        }
        client.lastSentSeq = queued.seq;
      }
      sendRaw(client.socket, queued.serialized);
    }

    client.mode = 'LIVE';
  }

  wss.on('connection', (socket, req) => {
    const parsedParams = parseUpgradeParams(req.url);
    if (!parsedParams.ok) {
      sendControl(socket, { type: 'error', message: parsedParams.error });
      socket.close(1008, parsedParams.error);
      return;
    }

    const { matchId, since } = parsedParams;

    // Step 1: Register immediately in BUFFERING mode before any async DB read.
    const client: RoomClient = {
      socket,
      matchId,
      mode: 'BUFFERING',
      lastSentSeq: since,
      buffer: [],
      isAlive: true,
      closed: false,
    };
    registerClient(client);

    logger.info('WebSocket client connected', {
      matchId,
      since,
      remoteAddress: req.socket.remoteAddress ?? 'unknown',
      roomClients: rooms.get(matchId)?.size ?? 0,
    });

    sendControl(socket, {
      type: 'connected',
      matchId,
      instanceId: env.INSTANCE_ID,
      since,
      timestamp: new Date().toISOString(),
    });

    socket.on('pong', () => {
      client.isAlive = true;
    });

    socket.on('message', (rawData) => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawDataToString(rawData));
      } catch {
        sendControl(socket, { type: 'error', message: 'Invalid JSON payload' });
        return;
      }

      const result = clientMessageSchema.safeParse(parsedJson);
      if (!result.success) {
        sendControl(socket, { type: 'error', message: 'Unsupported message format' });
        return;
      }

      if (result.data.type === 'ping') {
        sendControl(socket, { type: 'pong', timestamp: new Date().toISOString() });
      }
    });

    socket.on('close', (code, reason) => {
      unregisterClient(client);
      logger.info('WebSocket client disconnected', {
        matchId,
        code,
        reason: reason.toString('utf8'),
        roomClients: rooms.get(matchId)?.size ?? 0,
      });
    });

    socket.on('error', (error) => {
      logger.error('WebSocket client error', { matchId, error: error.message });
    });

    // Step 2-5: Replay DB rows > since, drain buffer, and switch to LIVE.
    void replayAndPromote(client, since);
  });

  const heartbeatTimer = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.isAlive) {
          unregisterClient(client);
          client.socket.terminate();
          continue;
        }
        client.isAlive = false;
        client.socket.ping();
      }
    }
  }, HEARTBEAT_INTERVAL_MS);

  heartbeatTimer.unref();

  wss.on('close', () => {
    clearInterval(heartbeatTimer);
    unsubscribeMessages();
  });

  function getClientCount(matchId?: string): number {
    if (matchId !== undefined) {
      return rooms.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const room of rooms.values()) {
      total += room.size;
    }
    return total;
  }

  async function close(): Promise<void> {
    clearInterval(heartbeatTimer);
    unsubscribeMessages();
    for (const room of rooms.values()) {
      for (const client of room) {
        client.closed = true;
        client.socket.close(1001, 'Server shutting down');
      }
    }
    rooms.clear();
    await new Promise<void>((resolve, reject) => {
      wss.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve();
      });
    });
  }

  return { wss, broadcast, broadcastSerialized, getClientCount, close };
}
