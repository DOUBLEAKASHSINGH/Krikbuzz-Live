import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import { z } from 'zod';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

const HEARTBEAT_INTERVAL_MS = 30_000;

const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping') }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

export type ServerMessage =
  | { type: 'connected'; instanceId: string; timestamp: string }
  | { type: 'pong'; timestamp: string }
  | { type: 'error'; message: string };

export interface WebSocketHub {
  wss: WebSocketServer;
  broadcast: (message: ServerMessage) => void;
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

function sendJson(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

export function createWebSocketServer(server: HttpServer): WebSocketHub {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const livenessMap = new WeakMap<WebSocket, boolean>();

  wss.on('connection', (socket, req) => {
    livenessMap.set(socket, true);
    logger.info('WebSocket client connected', {
      remoteAddress: req.socket.remoteAddress ?? 'unknown',
      clients: wss.clients.size,
    });

    sendJson(socket, {
      type: 'connected',
      instanceId: env.INSTANCE_ID,
      timestamp: new Date().toISOString(),
    });

    socket.on('pong', () => {
      livenessMap.set(socket, true);
    });

    socket.on('message', (rawData) => {
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawDataToString(rawData));
      } catch {
        sendJson(socket, { type: 'error', message: 'Invalid JSON payload' });
        return;
      }

      const result = clientMessageSchema.safeParse(parsedJson);
      if (!result.success) {
        sendJson(socket, { type: 'error', message: 'Unsupported message format' });
        return;
      }

      if (result.data.type === 'ping') {
        sendJson(socket, { type: 'pong', timestamp: new Date().toISOString() });
      }
    });

    socket.on('close', (code, reason) => {
      logger.info('WebSocket client disconnected', {
        code,
        reason: reason.toString('utf8'),
        clients: wss.clients.size,
      });
    });

    socket.on('error', (error) => {
      logger.error('WebSocket client error', { error: error.message });
    });
  });

  const heartbeatTimer = setInterval(() => {
    for (const client of wss.clients) {
      if (livenessMap.get(client) === false) {
        client.terminate();
        continue;
      }
      livenessMap.set(client, false);
      client.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);

  heartbeatTimer.unref();

  wss.on('close', () => {
    clearInterval(heartbeatTimer);
  });

  function broadcast(message: ServerMessage): void {
    const serialized = JSON.stringify(message);
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  }

  async function close(): Promise<void> {
    clearInterval(heartbeatTimer);
    for (const client of wss.clients) {
      client.close(1001, 'Server shutting down');
    }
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

  return { wss, broadcast, close };
}
