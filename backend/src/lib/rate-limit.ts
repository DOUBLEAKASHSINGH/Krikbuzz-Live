import { randomUUID } from 'node:crypto';
import { logger } from './logger.js';
import { redis } from './redis.js';

const SLIDING_WINDOW_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local windowMs = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, 0, now - windowMs)
local count = redis.call('ZCARD', key)
if count >= limit then
  return 0
end
redis.call('ZADD', key, now, member)
redis.call('PEXPIRE', key, windowMs)
return 1
`;

const memoryWindows = new Map<string, number[]>();
let lastFallbackWarnAt = 0;

function logFallbackWarning(error?: unknown): void {
  const now = Date.now();
  if (now - lastFallbackWarnAt < 30_000) {
    return;
  }
  lastFallbackWarnAt = now;
  const message = error instanceof Error ? error.message : error ? String(error) : 'Redis not ready';
  logger.warn('Redis rate limiter unavailable; using in-memory sliding window fallback', {
    error: message,
  });
}

function checkMemorySlidingWindow(key: string, limit: number, windowMs: number, now: number): boolean {
  const cutoff = now - windowMs;
  const existing = memoryWindows.get(key) ?? [];
  const active = existing.filter((timestamp) => timestamp > cutoff);

  if (active.length >= limit) {
    memoryWindows.set(key, active);
    return false;
  }

  active.push(now);
  memoryWindows.set(key, active);

  // Light opportunistic cleanup so inactive keys do not linger forever.
  if (memoryWindows.size > 5_000) {
    for (const [entryKey, timestamps] of memoryWindows.entries()) {
      if (timestamps.every((ts) => ts <= cutoff)) {
        memoryWindows.delete(entryKey);
      }
    }
  }

  return true;
}

export async function checkSlidingWindowRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  const now = Date.now();

  if (redis.status !== 'ready') {
    logFallbackWarning();
    return checkMemorySlidingWindow(key, limit, windowMs, now);
  }

  try {
    const member = `${now}:${randomUUID()}`;
    const result = await redis.eval(SLIDING_WINDOW_LUA, 1, key, String(now), String(windowMs), String(limit), member);
    return Number(result) === 1;
  } catch (error) {
    logFallbackWarning(error);
    return checkMemorySlidingWindow(key, limit, windowMs, now);
  }
}

export function resetMemoryRateLimits(): void {
  memoryWindows.clear();
}
