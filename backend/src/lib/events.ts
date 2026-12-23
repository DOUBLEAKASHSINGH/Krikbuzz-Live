import { EventEmitter } from 'node:events';
import type { Ball } from '../generated/prisma/client.js';
import type { InningsScorecard, MatchScorecard } from '../services/scorecard.js';
import type { LeaderboardEntry } from '../types/leaderboard.js';
import { logger } from './logger.js';
import { isRedisPubSubReady, MATCH_CHANNEL_PATTERN, pub, sub } from './redis.js';

export const MATCH_CHANNEL_PREFIX = 'match:';

export function getMatchChannel(matchId: string): string {
  return `${MATCH_CHANNEL_PREFIX}${matchId}`;
}

export function extractMatchIdFromChannel(channel: string): string | null {
  if (!channel.startsWith(MATCH_CHANNEL_PREFIX)) {
    return null;
  }
  const matchId = channel.slice(MATCH_CHANNEL_PREFIX.length);
  return matchId.length > 0 ? matchId : null;
}

export interface BallBroadcastMessage extends Ball {
  type: 'ball';
  scorecard?: MatchScorecard;
}

export interface CommentaryBroadcastMessage {
  type: 'commentary';
  matchId: string;
  seq: number;
  commentary: string;
}

export interface ChatMessagePayload {
  id: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface ChatBroadcastMessage {
  type: 'chat';
  matchId: string;
  message: ChatMessagePayload;
}

export interface LeaderboardBroadcastMessage {
  type: 'leaderboard';
  matchId: string;
  entries: LeaderboardEntry[];
}

export interface InningsSummaryBroadcastMessage {
  type: 'innings_summary';
  matchId: string;
  innings: number;
  summaryText: string;
  highlights: string[];
}

export interface InningsEndBroadcastMessage {
  type: 'innings_end';
  matchId: string;
  innings: number;
  scorecard: InningsScorecard;
  nextInnings: number | null;
}

export interface MatchEndBroadcastMessage {
  type: 'match_end';
  matchId: string;
  result: string;
  scorecard: MatchScorecard;
}

export interface MatchResetBroadcastMessage {
  type: 'match_reset';
  matchId: string;
}

export type WsBroadcastMessage =
  | BallBroadcastMessage
  | CommentaryBroadcastMessage
  | ChatBroadcastMessage
  | LeaderboardBroadcastMessage
  | InningsSummaryBroadcastMessage
  | InningsEndBroadcastMessage
  | MatchEndBroadcastMessage
  | MatchResetBroadcastMessage;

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

export interface SerializedMatchMessage {
  matchId: string;
  serialized: string;
  eventType: string;
  seq?: number;
}

type MatchEventListener = (event: MatchEvent) => void;
type SerializedMessageListener = (message: SerializedMatchMessage) => void;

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
  logger.warn('Failed to publish to Redis; fell back to local fan-out', { error: message });
}

export function formatBallMessage(ball: Ball, scorecard?: MatchScorecard): BallBroadcastMessage {
  return {
    ...ball,
    type: 'ball',
    seq: ball.seq,
    ...(scorecard !== undefined ? { scorecard } : {}),
  };
}

function parseMetaFromSerialized(serialized: string): { eventType: string; seq?: number } {
  try {
    const parsed: unknown = JSON.parse(serialized);
    if (typeof parsed !== 'object' || parsed === null) {
      return { eventType: 'unknown' };
    }
    const record = parsed as { type?: unknown; seq?: unknown };
    return {
      eventType: typeof record.type === 'string' ? record.type : 'unknown',
      ...(typeof record.seq === 'number' ? { seq: record.seq } : {}),
    };
  } catch {
    return { eventType: 'unknown' };
  }
}

function emitSerializedLocally(message: SerializedMatchMessage): void {
  emitter.emit('match_message', message);
}

sub.on('pmessage', (pattern: string, channel: string, rawMessage: string) => {
  if (pattern !== MATCH_CHANNEL_PATTERN) {
    return;
  }
  const matchId = extractMatchIdFromChannel(channel);
  if (!matchId) {
    return;
  }
  const meta = parseMetaFromSerialized(rawMessage);
  emitSerializedLocally({
    matchId,
    serialized: rawMessage,
    eventType: meta.eventType,
    seq: meta.seq,
  });
});

export function publishMatchMessage(matchId: string, message: WsBroadcastMessage): void {
  const serialized = JSON.stringify(message);
  const seq = 'seq' in message && typeof message.seq === 'number' ? message.seq : undefined;
  const envelope: SerializedMatchMessage = {
    matchId,
    serialized,
    eventType: message.type,
    seq,
  };

  if (isRedisPubSubReady()) {
    void pub.publish(getMatchChannel(matchId), serialized).catch((error: unknown) => {
      logRedisPublishFailure(error);
      emitSerializedLocally(envelope);
    });
    return;
  }

  emitSerializedLocally(envelope);
}

export function emitMatchEvent(event: MatchEvent): void {
  emitter.emit('match_event', event);
  emitter.emit(event.type, event);

  if (event.type === 'ball') {
    publishMatchMessage(event.matchId, formatBallMessage(event.ball, event.scorecard));
  } else if (event.type === 'innings_end') {
    publishMatchMessage(event.matchId, {
      type: 'innings_end',
      matchId: event.matchId,
      innings: event.innings,
      scorecard: event.scorecard,
      nextInnings: event.nextInnings,
    });
  } else if (event.type === 'match_end') {
    publishMatchMessage(event.matchId, {
      type: 'match_end',
      matchId: event.matchId,
      result: event.result,
      scorecard: event.scorecard,
    });
  } else if (event.type === 'match_reset') {
    publishMatchMessage(event.matchId, {
      type: 'match_reset',
      matchId: event.matchId,
    });
  }
}

export function onMatchEvent(listener: MatchEventListener): () => void {
  emitter.on('match_event', listener);
  return () => {
    emitter.off('match_event', listener);
  };
}

export function onMatchMessage(listener: SerializedMessageListener): () => void {
  emitter.on('match_message', listener);
  return () => {
    emitter.off('match_message', listener);
  };
}
