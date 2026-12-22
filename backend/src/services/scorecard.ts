import type { ExtraType } from '../generated/prisma/enums.js';

export interface BallInput {
  seq: number;
  innings: number;
  over: number;
  ballInOver: number;
  isLegal: boolean;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: string | null;
  batterName: string;
  bowlerName: string;
  commentary?: string | null;
}

export interface BatterStats {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  wicketType: string | null;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface OverTotal {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  deliveries: number;
}

export interface InningsScorecard {
  innings: number;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  overTotals: OverTotal[];
}

export interface MatchScorecard {
  currentInnings: number;
  totalRuns: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  totalBalls: number;
  lastSeq: number;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  overTotals: OverTotal[];
  innings: InningsScorecard[];
}

interface BatterAccumulator {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  wicketType: string | null;
}

interface BowlerAccumulator {
  name: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
}

interface OverAccumulator {
  over: number;
  runs: number;
  wickets: number;
  legalBalls: number;
  deliveries: number;
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatOvers(legalBalls: number): string {
  const safeLegalBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeLegalBalls / 6);
  const ballsInCurrentOver = safeLegalBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

export function calculateRunRate(runs: number, legalBalls: number): number {
  if (legalBalls <= 0) {
    return 0;
  }
  return roundToTwoDecimals(runs / (legalBalls / 6));
}

export function calculateStrikeRate(runs: number, ballsFaced: number): number {
  if (ballsFaced <= 0) {
    return 0;
  }
  return roundToTwoDecimals((runs / ballsFaced) * 100);
}

export function isLegalExtraType(extraType: ExtraType): boolean {
  return extraType !== 'WIDE' && extraType !== 'NO_BALL';
}

function isBowlerCreditedWicket(wicketType: string | null): boolean {
  if (!wicketType) {
    return true;
  }
  const normalized = wicketType.trim().toLowerCase();
  return normalized !== 'run out' && normalized !== 'retired hurt' && normalized !== 'retired out';
}

function sortBySeq(balls: readonly BallInput[]): BallInput[] {
  return [...balls].sort((a, b) => a.seq - b.seq);
}

export function computeInningsScorecard(
  balls: readonly BallInput[],
  inningsNumber: number,
): InningsScorecard {
  const ordered = sortBySeq(balls).filter((ball) => ball.innings === inningsNumber);

  let totalRuns = 0;
  let wickets = 0;
  let legalBalls = 0;

  const battersMap = new Map<string, BatterAccumulator>();
  const bowlersMap = new Map<string, BowlerAccumulator>();
  const oversMap = new Map<number, OverAccumulator>();

  for (const ball of ordered) {
    const deliveryRuns = ball.runsOffBat + ball.extras;
    const legal = ball.isLegal && isLegalExtraType(ball.extraType);
    const isWide = ball.extraType === 'WIDE';
    const bowlerExtraRuns =
      ball.extraType === 'WIDE' || ball.extraType === 'NO_BALL' ? ball.extras : 0;

    totalRuns += deliveryRuns;
    if (legal) {
      legalBalls += 1;
    }
    if (ball.isWicket) {
      wickets += 1;
    }

    let batter = battersMap.get(ball.batterName);
    if (!batter) {
      batter = {
        name: ball.batterName,
        runs: 0,
        ballsFaced: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        wicketType: null,
      };
      battersMap.set(ball.batterName, batter);
    }

    batter.runs += ball.runsOffBat;
    if (!isWide) {
      batter.ballsFaced += 1;
    }
    if (ball.runsOffBat === 4) {
      batter.fours += 1;
    } else if (ball.runsOffBat === 6) {
      batter.sixes += 1;
    }
    if (ball.isWicket) {
      batter.isOut = true;
      batter.wicketType = ball.wicketType ?? 'out';
    }

    let bowler = bowlersMap.get(ball.bowlerName);
    if (!bowler) {
      bowler = {
        name: ball.bowlerName,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
      };
      bowlersMap.set(ball.bowlerName, bowler);
    }

    if (legal) {
      bowler.legalBalls += 1;
    }
    bowler.runsConceded += ball.runsOffBat + bowlerExtraRuns;
    if (ball.isWicket && isBowlerCreditedWicket(ball.wicketType)) {
      bowler.wickets += 1;
    }

    let overEntry = oversMap.get(ball.over);
    if (!overEntry) {
      overEntry = {
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        deliveries: 0,
      };
      oversMap.set(ball.over, overEntry);
    }

    overEntry.runs += deliveryRuns;
    overEntry.deliveries += 1;
    if (legal) {
      overEntry.legalBalls += 1;
    }
    if (ball.isWicket) {
      overEntry.wickets += 1;
    }
  }

  const batters: BatterStats[] = Array.from(battersMap.values()).map((batter) => ({
    name: batter.name,
    runs: batter.runs,
    ballsFaced: batter.ballsFaced,
    fours: batter.fours,
    sixes: batter.sixes,
    strikeRate: calculateStrikeRate(batter.runs, batter.ballsFaced),
    isOut: batter.isOut,
    wicketType: batter.wicketType,
  }));

  const bowlers: BowlerStats[] = Array.from(bowlersMap.values()).map((bowler) => ({
    name: bowler.name,
    legalBalls: bowler.legalBalls,
    overs: formatOvers(bowler.legalBalls),
    runsConceded: bowler.runsConceded,
    wickets: bowler.wickets,
    economy: calculateRunRate(bowler.runsConceded, bowler.legalBalls),
  }));

  const overTotals: OverTotal[] = Array.from(oversMap.values()).sort((a, b) => a.over - b.over);

  return {
    innings: inningsNumber,
    totalRuns,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(totalRuns, legalBalls),
    batters,
    bowlers,
    overTotals,
  };
}

export function computeMatchScorecard(balls: readonly BallInput[]): MatchScorecard {
  const ordered = sortBySeq(balls);
  const lastBall = ordered[ordered.length - 1];

  const inningsNumbers = Array.from(new Set(ordered.map((ball) => ball.innings))).sort(
    (a, b) => a - b,
  );

  const innings =
    inningsNumbers.length > 0
      ? inningsNumbers.map((num) => computeInningsScorecard(ordered, num))
      : [computeInningsScorecard([], 1)];

  const activeInnings = innings[innings.length - 1] ?? computeInningsScorecard([], 1);
  const firstInnings = innings[0];
  const target =
    activeInnings.innings >= 2 && firstInnings ? firstInnings.totalRuns + 1 : null;

  return {
    currentInnings: activeInnings.innings,
    totalRuns: activeInnings.totalRuns,
    wickets: activeInnings.wickets,
    legalBalls: activeInnings.legalBalls,
    overs: activeInnings.overs,
    runRate: activeInnings.runRate,
    target,
    totalBalls: ordered.length,
    lastSeq: lastBall ? lastBall.seq : 0,
    batters: activeInnings.batters,
    bowlers: activeInnings.bowlers,
    overTotals: activeInnings.overTotals,
    innings,
  };
}
