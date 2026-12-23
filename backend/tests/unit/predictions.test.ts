import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env['DATABASE_URL'] ??=
  'postgresql://krikbuzz:krikbuzz@localhost:5432/krikbuzz_live?schema=public';
process.env['REDIS_URL'] ??= 'redis://localhost:6379';
process.env['JWT_SECRET'] ??= 'unit-test-secret-key-at-least-16-chars';

const {
  calculatePredictionPoints,
  computeLeaderboard,
  fromPrismaBucket,
  getBucketForRuns,
  isPredictionOverLocked,
  toPrismaBucket,
} = await import('../../src/services/predictions.js');

describe('predictions scoring and locking', () => {
  it('round-trips API and Prisma buckets accurately', () => {
    for (const bucket of ['0-5', '6-10', '11+'] as const) {
      assert.equal(fromPrismaBucket(toPrismaBucket(bucket)), bucket);
    }
  });

  it('maps over runs to the right bucket boundaries', () => {
    assert.equal(getBucketForRuns(0), '0-5');
    assert.equal(getBucketForRuns(5), '0-5');
    assert.equal(getBucketForRuns(6), '6-10');
    assert.equal(getBucketForRuns(10), '6-10');
    assert.equal(getBucketForRuns(11), '11+');
    assert.equal(getBucketForRuns(24), '11+');
  });

  it('awards 10 for exact, 3 for adjacent, and 0 for far bucket predictions', () => {
    assert.equal(calculatePredictionPoints('0-5', 3), 10);
    assert.equal(calculatePredictionPoints('0-5', 8), 3);
    assert.equal(calculatePredictionPoints('0-5', 14), 0);

    assert.equal(calculatePredictionPoints('6-10', 2), 3);
    assert.equal(calculatePredictionPoints('6-10', 7), 10);
    assert.equal(calculatePredictionPoints('6-10', 12), 3);

    assert.equal(calculatePredictionPoints('11+', 4), 0);
    assert.equal(calculatePredictionPoints('11+', 9), 3);
    assert.equal(calculatePredictionPoints('11+', 16), 10);
  });

  it('enforces over-locking rules strictly', () => {
    const matchStart = { status: 'LIVE' as const, currentInnings: 1, currentOver: 0 };
    assert.equal(isPredictionOverLocked(matchStart, 1, 1).locked, false);
    assert.equal(isPredictionOverLocked(matchStart, 1, 2).locked, false);

    const midOver2 = { status: 'LIVE' as const, currentInnings: 1, currentOver: 2 };
    assert.equal(isPredictionOverLocked(midOver2, 1, 1).locked, true);
    assert.equal(isPredictionOverLocked(midOver2, 1, 2).locked, true);
    assert.equal(isPredictionOverLocked(midOver2, 1, 3).locked, false);
    assert.equal(isPredictionOverLocked(midOver2, 2, 1).locked, false);

    const inn2 = { status: 'LIVE' as const, currentInnings: 2, currentOver: 1 };
    assert.equal(isPredictionOverLocked(inn2, 1, 5).locked, true);
    assert.equal(isPredictionOverLocked(inn2, 2, 1).locked, true);
    assert.equal(isPredictionOverLocked(inn2, 2, 2).locked, false);

    // DB ball safety net locks even if match.currentOver lags behind.
    assert.equal(isPredictionOverLocked(matchStart, 1, 1, true).locked, true);

    const done = { status: 'COMPLETED' as const, currentInnings: 2, currentOver: 5 };
    assert.equal(isPredictionOverLocked(done, 2, 6).locked, true);
  });

  it('aggregates leaderboard sorted by points with earliest-prediction tie-break', () => {
    const t1 = new Date('2026-12-23T10:00:00Z');
    const t2 = new Date('2026-12-23T10:01:00Z');
    const t3 = new Date('2026-12-23T10:02:00Z');

    const board = computeLeaderboard([
      { userId: 'u2', userName: 'Bob', pointsAwarded: 10, createdAt: t2 },
      { userId: 'u2', userName: 'Bob', pointsAwarded: 3, createdAt: t3 },
      { userId: 'u1', userName: 'Alice', pointsAwarded: 10, createdAt: t1 },
      { userId: 'u1', userName: 'Alice', pointsAwarded: 3, createdAt: t3 },
      { userId: 'u3', userName: 'Cara', pointsAwarded: 10, createdAt: t2 },
      { userId: 'u3', userName: 'Cara', pointsAwarded: 10, createdAt: t3 },
    ]);

    assert.deepEqual(board, [
      { userId: 'u3', name: 'Cara', points: 20, correctPredictions: 2 },
      { userId: 'u1', name: 'Alice', points: 13, correctPredictions: 1 },
      { userId: 'u2', name: 'Bob', points: 13, correctPredictions: 1 },
    ]);
  });
});
