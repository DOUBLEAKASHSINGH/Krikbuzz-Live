import type { PredictionBucket } from '../generated/prisma/enums.js';
import { publishMatchMessage } from '../lib/events.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import type { LeaderboardEntry } from '../types/leaderboard.js';

export type ApiPredictionBucket = '0-5' | '6-10' | '11+';

const BUCKET_INDEX: Record<ApiPredictionBucket, number> = {
  '0-5': 0,
  '6-10': 1,
  '11+': 2,
};

const API_TO_PRISMA_BUCKET: Record<ApiPredictionBucket, PredictionBucket> = {
  '0-5': 'BUCKET_0_5',
  '6-10': 'BUCKET_6_10',
  '11+': 'BUCKET_11_PLUS',
};

const PRISMA_TO_API_BUCKET: Record<PredictionBucket, ApiPredictionBucket> = {
  BUCKET_0_5: '0-5',
  BUCKET_6_10: '6-10',
  BUCKET_11_PLUS: '11+',
};

export const EXACT_MATCH_POINTS = 10;
export const ADJACENT_MATCH_POINTS = 3;

export function isPredictionOverLocked(
  match: { status: 'LIVE' | 'COMPLETED'; currentInnings: number; currentOver: number },
  targetInnings: number,
  targetOver: number,
  hasStartedBallInDb = false,
): { locked: boolean; reason?: string } {
  if (match.status === 'COMPLETED') {
    return { locked: true, reason: 'Cannot submit predictions for a completed match' };
  }
  if (targetInnings < match.currentInnings) {
    return { locked: true, reason: 'Cannot predict a previous innings' };
  }
  if (targetInnings === match.currentInnings && targetOver <= match.currentOver) {
    return {
      locked: true,
      reason: `Over ${targetOver} in innings ${targetInnings} has already started and is locked`,
    };
  }
  if (hasStartedBallInDb) {
    return {
      locked: true,
      reason: `Over ${targetOver} in innings ${targetInnings} has already started and is locked`,
    };
  }
  return { locked: false };
}

export function toPrismaBucket(bucket: ApiPredictionBucket): PredictionBucket {
  return API_TO_PRISMA_BUCKET[bucket];
}

export function fromPrismaBucket(bucket: PredictionBucket): ApiPredictionBucket {
  return PRISMA_TO_API_BUCKET[bucket];
}

export function getBucketForRuns(runs: number): ApiPredictionBucket {
  if (runs <= 5) {
    return '0-5';
  }
  if (runs <= 10) {
    return '6-10';
  }
  return '11+';
}

export function calculatePredictionPoints(
  predictedBucket: ApiPredictionBucket,
  actualRuns: number,
): number {
  const predIdx = BUCKET_INDEX[predictedBucket];
  const actualIdx = BUCKET_INDEX[getBucketForRuns(actualRuns)];
  const diff = Math.abs(predIdx - actualIdx);

  if (diff === 0) {
    return EXACT_MATCH_POINTS;
  }
  if (diff === 1) {
    return ADJACENT_MATCH_POINTS;
  }
  return 0;
}

export interface PredictionAggregationInput {
  userId: string;
  userName: string;
  pointsAwarded: number | null;
  createdAt: Date;
}

interface LeaderboardAccumulator {
  userId: string;
  name: string;
  points: number;
  correctPredictions: number;
  earliestPredictionMs: number;
}

export function computeLeaderboard(rows: readonly PredictionAggregationInput[]): LeaderboardEntry[] {
  const byUser = new Map<string, LeaderboardAccumulator>();

  for (const row of rows) {
    const createdMs = row.createdAt.getTime();
    const awarded = row.pointsAwarded ?? 0;
    const isExact = row.pointsAwarded === EXACT_MATCH_POINTS;

    let entry = byUser.get(row.userId);
    if (!entry) {
      entry = {
        userId: row.userId,
        name: row.userName,
        points: 0,
        correctPredictions: 0,
        earliestPredictionMs: createdMs,
      };
      byUser.set(row.userId, entry);
    }

    entry.points += awarded;
    if (isExact) {
      entry.correctPredictions += 1;
    }
    if (createdMs < entry.earliestPredictionMs) {
      entry.earliestPredictionMs = createdMs;
    }
  }

  return Array.from(byUser.values())
    .sort((a, b) => {
      if (b.points !== a.points) {
        return b.points - a.points;
      }
      if (a.earliestPredictionMs !== b.earliestPredictionMs) {
        return a.earliestPredictionMs - b.earliestPredictionMs;
      }
      return a.userId.localeCompare(b.userId);
    })
    .map(({ userId, name, points, correctPredictions }) => ({
      userId,
      name,
      points,
      correctPredictions,
    }));
}

export async function getMatchLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
  const predictions = await prisma.prediction.findMany({
    where: { matchId },
    select: {
      userId: true,
      pointsAwarded: true,
      createdAt: true,
      user: {
        select: {
          name: true,
        },
      },
    },
  });

  return computeLeaderboard(
    predictions.map((prediction) => ({
      userId: prediction.userId,
      userName: prediction.user.name,
      pointsAwarded: prediction.pointsAwarded,
      createdAt: prediction.createdAt,
    })),
  );
}

export async function scorePredictionsForOver(
  matchId: string,
  innings: number,
  over: number,
  actualRuns: number,
): Promise<{ scoredCount: number; actualBucket: ApiPredictionBucket }> {
  const actualBucket = getBucketForRuns(actualRuns);

  const pendingPredictions = await prisma.prediction.findMany({
    where: {
      matchId,
      innings,
      over,
      pointsAwarded: null,
    },
    select: {
      id: true,
      bucket: true,
    },
  });

  if (pendingPredictions.length === 0) {
    return { scoredCount: 0, actualBucket };
  }

  const bucketsByPoints = new Map<number, string[]>();
  for (const prediction of pendingPredictions) {
    const apiBucket = fromPrismaBucket(prediction.bucket);
    const points = calculatePredictionPoints(apiBucket, actualRuns);
    const ids = bucketsByPoints.get(points) ?? [];
    ids.push(prediction.id);
    bucketsByPoints.set(points, ids);
  }

  await prisma.$transaction(async (tx) => {
    for (const [points, ids] of bucketsByPoints.entries()) {
      await tx.prediction.updateMany({
        where: { id: { in: ids } },
        data: { pointsAwarded: points },
      });
    }
  });

  const entries = await getMatchLeaderboard(matchId);
  publishMatchMessage(matchId, {
    type: 'leaderboard',
    matchId,
    entries,
  });

  logger.info('Scored over predictions and broadcast leaderboard', {
    matchId,
    innings,
    over,
    actualRuns,
    actualBucket,
    scoredCount: pendingPredictions.length,
  });

  return { scoredCount: pendingPredictions.length, actualBucket };
}
