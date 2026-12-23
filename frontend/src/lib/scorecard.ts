import type { BallData, MatchScorecard } from '../types/match';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatOvers(legalBalls: number): string {
  const safe = Math.max(0, Math.floor(legalBalls));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function getBallBadgeLabel(ball: BallData): string {
  if (ball.isWicket) {
    return 'W';
  }
  if (ball.extraType === 'WIDE') {
    return ball.extras > 1 ? `${ball.extras}Wd` : 'Wd';
  }
  if (ball.extraType === 'NO_BALL') {
    return ball.runsOffBat > 0 ? `${ball.runsOffBat}Nb` : 'Nb';
  }
  if (ball.extraType === 'BYE') {
    return `${ball.extras}B`;
  }
  if (ball.extraType === 'LEG_BYE') {
    return `${ball.extras}Lb`;
  }
  if (ball.runsOffBat === 0) {
    return '•';
  }
  return String(ball.runsOffBat);
}

export function getBallBadgeTone(ball: BallData): string {
  if (ball.isWicket) {
    return 'ball-wicket';
  }
  if (ball.runsOffBat === 6) {
    return 'ball-six';
  }
  if (ball.runsOffBat === 4) {
    return 'ball-four';
  }
  if (ball.extraType !== 'NONE') {
    return 'ball-extra';
  }
  if (ball.runsOffBat === 0) {
    return 'ball-dot';
  }
  return 'ball-run';
}

export function deriveQuickScorecard(balls: readonly BallData[]): MatchScorecard {
  if (balls.length === 0) {
    return {
      currentInnings: 1,
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
      runRate: 0,
      target: null,
      totalBalls: 0,
      lastSeq: 0,
      batters: [],
      bowlers: [],
      overTotals: [],
      innings: [],
    };
  }

  const ordered = [...balls].sort((a, b) => a.seq - b.seq);
  const inningsNumbers = Array.from(new Set(ordered.map((b) => b.innings))).sort((a, b) => a - b);
  const currentInnings = inningsNumbers[inningsNumbers.length - 1] ?? 1;

  const innings1Runs = ordered
    .filter((b) => b.innings === 1)
    .reduce((sum, b) => sum + b.runsOffBat + b.extras, 0);

  const activeBalls = ordered.filter((b) => b.innings === currentInnings);
  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;

  for (const ball of activeBalls) {
    totalRuns += ball.runsOffBat + ball.extras;
    if (ball.isLegal && ball.extraType !== 'WIDE' && ball.extraType !== 'NO_BALL') {
      legalBalls += 1;
    }
    if (ball.isWicket) {
      wickets += 1;
    }
  }

  const lastBall = ordered[ordered.length - 1];
  const runRate = legalBalls > 0 ? round2(totalRuns / (legalBalls / 6)) : 0;

  return {
    currentInnings,
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    target: currentInnings >= 2 ? innings1Runs + 1 : null,
    totalBalls: ordered.length,
    lastSeq: lastBall ? lastBall.seq : 0,
    batters: [],
    bowlers: [],
    overTotals: [],
    innings: [],
  };
}

export function getActiveOver(balls: readonly BallData[], currentInnings: number): number {
  let maxOver = 0;
  for (const ball of balls) {
    if (ball.innings === currentInnings && ball.over > maxOver) {
      maxOver = ball.over;
    }
  }
  return maxOver;
}
