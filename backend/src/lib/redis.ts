import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from './logger.js';

function createRedisClient(role: 'pub' | 'sub'): Redis {
  const client = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
  });

  client.on('connect', () => {
    logger.info('Redis connecting', { role });
  });

  client.on('ready', () => {
    logger.info('Redis ready', { role });
  });

  client.on('error', (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    logger.error('Redis error', { role, error: message });
  });

  return client;
}

export const pub: Redis = createRedisClient('pub');
export const sub: Redis = createRedisClient('sub');

// Backward-compatible alias for general Redis commands.
export const redis: Redis = pub;

export const MATCH_CHANNEL_PATTERN = 'match:*';

let isSubscribedToMatches = false;
let subscribingPromise: Promise<void> | null = null;

export function isRedisPubSubReady(): boolean {
  return pub.status === 'ready' && sub.status === 'ready' && isSubscribedToMatches;
}

async function ensureMatchSubscription(): Promise<void> {
  if (sub.status !== 'ready' || isSubscribedToMatches || subscribingPromise) {
    return subscribingPromise ?? undefined;
  }

  subscribingPromise = sub
    .psubscribe(MATCH_CHANNEL_PATTERN)
    .then(() => {
      isSubscribedToMatches = true;
      logger.info('Redis subscribed to match pattern', { pattern: MATCH_CHANNEL_PATTERN });
    })
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn('Failed to subscribe to Redis match pattern', { error: message });
    })
    .finally(() => {
      subscribingPromise = null;
    });

  return subscribingPromise;
}

sub.on('ready', () => {
  void ensureMatchSubscription();
});

sub.on('close', () => {
  isSubscribedToMatches = false;
});

sub.on('end', () => {
  isSubscribedToMatches = false;
});

export async function connectRedisPubSub(): Promise<void> {
  const connectTasks: Promise<unknown>[] = [];

  if (pub.status === 'wait') {
    connectTasks.push(pub.connect());
  }
  if (sub.status === 'wait') {
    connectTasks.push(sub.connect());
  }

  const results = await Promise.allSettled(connectTasks);
  for (const result of results) {
    if (result.status === 'rejected') {
      const reason = result.reason instanceof Error ? result.reason.message : String(result.reason);
      logger.warn('Redis unavailable; using local event bus fallback', { error: reason });
    }
  }

  await ensureMatchSubscription();
}

async function disconnectClient(client: Redis): Promise<void> {
  if (client.status === 'ready' || client.status === 'connect' || client.status === 'reconnecting') {
    await client.quit();
  } else {
    client.disconnect();
  }
}

export async function disconnectRedis(): Promise<void> {
  isSubscribedToMatches = false;
  await Promise.allSettled([disconnectClient(sub), disconnectClient(pub)]);
}
