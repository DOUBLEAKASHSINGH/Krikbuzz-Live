import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateRunRate,
  computeMatchScorecard,
  formatOvers,
  type BallInput,
} from '../../src/services/scorecard.js';

function makeBall(overrides: Partial<BallInput> & Pick<BallInput, 'seq'>): BallInput {
  const extraType = overrides.extraType ?? 'NONE';
  return {
    innings: 1,
    over: 1,
    ballInOver: 1,
    isLegal: extraType !== 'WIDE' && extraType !== 'NO_BALL',
    runsOffBat: 0,
    extras: 0,
    extraType,
    isWicket: false,
    wicketType: null,
    batterName: 'Rohit',
    bowlerName: 'Starc',
    ...overrides,
  };
}

describe('scorecard engine', () => {
  it('handles 0 legal balls safely without dividing by zero', () => {
    const empty = computeMatchScorecard([]);
    assert.equal(empty.totalRuns, 0);
    assert.equal(empty.wickets, 0);
    assert.equal(empty.legalBalls, 0);
    assert.equal(empty.overs, '0.0');
    assert.equal(empty.runRate, 0);
    assert.equal(empty.target, null);
    assert.equal(empty.lastSeq, 0);
    assert.equal(calculateRunRate(10, 0), 0);
  });

  it('formats overs accurately from legal ball counts', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(12), '2.0');
    assert.equal(formatOvers(14), '2.2');
  });

  it('does not advance legal balls or overs on wides and no-balls', () => {
    const balls: BallInput[] = [
      makeBall({ seq: 1, over: 1, ballInOver: 1, runsOffBat: 4 }),
      makeBall({ seq: 2, over: 1, ballInOver: 2, extraType: 'WIDE', extras: 1 }),
      makeBall({ seq: 3, over: 1, ballInOver: 2, extraType: 'NO_BALL', runsOffBat: 4, extras: 1 }),
      makeBall({ seq: 4, over: 1, ballInOver: 2, extraType: 'BYE', extras: 2 }),
      makeBall({ seq: 5, over: 1, ballInOver: 3, runsOffBat: 6 }),
      makeBall({ seq: 6, over: 1, ballInOver: 4, runsOffBat: 0, isWicket: true, wicketType: 'caught' }),
      makeBall({ seq: 7, over: 1, ballInOver: 5, runsOffBat: 0, isWicket: true, wicketType: 'run out', batterName: 'Kohli' }),
      makeBall({ seq: 8, over: 1, ballInOver: 6, runsOffBat: 1 }),
    ];

    const card = computeMatchScorecard(balls);
    assert.equal(card.totalBalls, 8);
    assert.equal(card.lastSeq, 8);
    assert.equal(card.legalBalls, 6);
    assert.equal(card.overs, '1.0');
    assert.equal(card.totalRuns, 19);
    assert.equal(card.wickets, 2);
    assert.equal(card.runRate, 19);

    const rohit = card.batters.find((b) => b.name === 'Rohit');
    assert.ok(rohit);
    assert.equal(rohit.runs, 15);
    assert.equal(rohit.ballsFaced, 6); // includes no-ball + bye, excludes wide
    assert.equal(rohit.fours, 2);
    assert.equal(rohit.sixes, 1);
    assert.equal(rohit.isOut, true);

    const starc = card.bowlers.find((b) => b.name === 'Starc');
    assert.ok(starc);
    assert.equal(starc.legalBalls, 6);
    assert.equal(starc.overs, '1.0');
    assert.equal(starc.runsConceded, 17); // excludes 2 byes
    assert.equal(starc.wickets, 1); // excludes run out
    assert.equal(starc.economy, 17);
  });

  it('rolls over cleanly into innings 2 and computes target', () => {
    const balls: BallInput[] = [
      makeBall({ seq: 1, innings: 1, over: 1, ballInOver: 1, runsOffBat: 6 }),
      makeBall({ seq: 2, innings: 1, over: 1, ballInOver: 2, runsOffBat: 4 }),
      makeBall({ seq: 3, innings: 1, over: 1, ballInOver: 3, runsOffBat: 2 }),
      makeBall({ seq: 4, innings: 2, over: 1, ballInOver: 1, batterName: 'Head', bowlerName: 'Bumrah', runsOffBat: 4 }),
      makeBall({ seq: 5, innings: 2, over: 1, ballInOver: 2, batterName: 'Head', bowlerName: 'Bumrah', runsOffBat: 1 }),
    ];

    const card = computeMatchScorecard(balls);
    assert.equal(card.innings.length, 2);
    assert.equal(card.innings[0]?.totalRuns, 12);
    assert.equal(card.innings[0]?.overs, '0.3');
    assert.equal(card.currentInnings, 2);
    assert.equal(card.target, 13);
    assert.equal(card.totalRuns, 5);
    assert.equal(card.overs, '0.2');
    assert.equal(card.runRate, 15);
  });
});
