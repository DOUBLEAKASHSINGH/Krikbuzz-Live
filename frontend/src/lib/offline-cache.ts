import type { BallData, MatchScorecard } from '../types/match';

const CACHE_PREFIX = 'krikbuzz_offline_match_';
export const MAX_CACHED_BALLS = 30;

export interface OfflineMatchSnapshot {
  matchId: string;
  scorecard: MatchScorecard | null;
  balls: BallData[];
  lastSeq: number;
  savedAt: string;
}

function getStorageKey(matchId: string): string {
  return `${CACHE_PREFIX}${matchId}`;
}

export function loadOfflineSnapshot(matchId: string): OfflineMatchSnapshot | null {
  try {
    const raw = window.localStorage.getItem(getStorageKey(matchId));
    if (!raw) {
      return null;
    }

    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }

    const record = parsed as Partial<OfflineMatchSnapshot>;
    if (record.matchId !== matchId || !Array.isArray(record.balls)) {
      return null;
    }

    const balls = record.balls
      .filter(
        (ball): ball is BallData =>
          typeof ball === 'object' &&
          ball !== null &&
          typeof (ball as BallData).seq === 'number' &&
          typeof (ball as BallData).innings === 'number',
      )
      .sort((a, b) => a.seq - b.seq)
      .slice(-MAX_CACHED_BALLS);

    const lastBall = balls[balls.length - 1];
    const lastSeq =
      typeof record.lastSeq === 'number' && Number.isFinite(record.lastSeq) && record.lastSeq >= 0
        ? record.lastSeq
        : lastBall
          ? lastBall.seq
          : 0;

    return {
      matchId,
      scorecard:
        typeof record.scorecard === 'object' && record.scorecard !== null
          ? record.scorecard
          : null,
      balls,
      lastSeq,
      savedAt: typeof record.savedAt === 'string' ? record.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveOfflineSnapshot(
  matchId: string,
  scorecard: MatchScorecard | null,
  balls: readonly BallData[],
  lastSeq: number,
): string {
  const savedAt = new Date().toISOString();
  const snapshot: OfflineMatchSnapshot = {
    matchId,
    scorecard,
    balls: balls.slice(-MAX_CACHED_BALLS),
    lastSeq,
    savedAt,
  };

  try {
    window.localStorage.setItem(getStorageKey(matchId), JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or private browsing errors cleanly.
  }

  return savedAt;
}
