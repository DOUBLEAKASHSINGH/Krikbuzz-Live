import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from './logger.js';

function createRedisClient(role: string): Redis {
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

export const redis: Redis = createRedisClient('command');

export function createRedisSubscriber(): Redis {
  return createRedisClient('subscriber');
}

export async function disconnectRedis(): Promise<void> {
  if (redis.status === 'ready' || redis.status === 'connect' || redis.status === 'reconnecting') {
    await redis.quit();
  } else {
    redis.disconnect();
  }
}
