import { EventEmitter } from 'node:events';
import type { Ball } from '../generated/prisma/client.js';
import type { InningsScorecard, MatchScorecard } from '../services/scorecard.js';
import { logger } from './logger.js';
import { redis } from './redis.js';

export const MATCH_EVENTS_CHANNEL = 'krikbuzz:match-events';

export function getMatchChannel(matchId: string): string {
  return `krikbuzz:match:${matchId}`;
}

export type MatchEvent =
  | { type: 'ball'; matchId: string; ball: Ball; scorecard: MatchScorecard }
  | {
      type: 'innings_end';
      matchId: string;
      innings: number;
      scorecard: InningsScorecard;
      nextInnings: number | null;
    }
  | { type: 'match_end'; matchId: string; result: string; scorecard: MatchScorecard }
  | { type: 'match_reset'; matchId: string };

type MatchEventListener = (event: MatchEvent) => void;

const emitter = new EventEmitter();
emitter.setMaxListeners(50);

let lastRedisWarnAt = 0;

function logRedisPublishFailure(error: unknown): void {
  const now = Date.now();
  if (now - lastRedisWarnAt < 30_000) {
    return;
  }
  lastRedisWarnAt = now;
  const message = error instanceof Error ? error.message : String(error);
  logger.warn('Failed to publish match event to Redis; local bus still active', { error: message });
}

export function emitMatchEvent(event: MatchEvent): void {
  emitter.emit('match_event', event);
  emitter.emit(event.type, event);

  if (redis.status !== 'ready') {
    return;
  }

  const serialized = JSON.stringify(event);
  void Promise.all([
    redis.publish(MATCH_EVENTS_CHANNEL, serialized),
    redis.publish(getMatchChannel(event.matchId), serialized),
  ]).catch(logRedisPublishFailure);
}

export function onMatchEvent(listener: MatchEventListener): () => void {
  emitter.on('match_event', listener);
  return () => {
    emitter.off('match_event', listener);
  };
}
