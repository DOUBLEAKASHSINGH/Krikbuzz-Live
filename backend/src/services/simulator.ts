import type { Ball, ExtraType, Match } from '../generated/prisma/client.js';
import { emitMatchEvent, publishMatchMessage } from '../lib/events.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../middleware/error-handler.js';
import { scorePredictionsForOver } from './predictions.js';
import {
  computeInningsScorecard,
  computeMatchScorecard,
  isLegalExtraType,
  type InningsScorecard,
  type MatchScorecard,
} from './scorecard.js';

export const DEMO_MATCH_ID = 'demo';
export const DEFAULT_OVERS_PER_INNINGS = 5;
export const BALL_INTERVAL_MS = 2_500;
export const INNINGS_BREAK_MS = 8_000;
export const MATCH_RESET_DELAY_MS = 10_000;
export const MAX_WICKETS = 10;

const TEAM_LINEUPS: Record<string, { batters: readonly string[]; bowlers: readonly string[] }> = {
  IND: {
    batters: [
      'Rohit Sharma',
      'Yashasvi Jaiswal',
      'Virat Kohli',
      'Suryakumar Yadav',
      'Rishabh Pant',
      'Hardik Pandya',
      'Ravindra Jadeja',
      'Axar Patel',
      'Kuldeep Yadav',
      'Jasprit Bumrah',
      'Arshdeep Singh',
    ],
    bowlers: [
      'Jasprit Bumrah',
      'Arshdeep Singh',
      'Mohammed Siraj',
      'Hardik Pandya',
      'Kuldeep Yadav',
    ],
  },
  AUS: {
    batters: [
      'Travis Head',
      'Mitchell Marsh',
      'David Warner',
      'Steve Smith',
      'Glenn Maxwell',
      'Marcus Stoinis',
      'Josh Inglis',
      'Pat Cummins',
      'Mitchell Starc',
      'Adam Zampa',
      'Josh Hazlewood',
    ],
    bowlers: [
      'Mitchell Starc',
      'Josh Hazlewood',
      'Pat Cummins',
      'Adam Zampa',
      'Glenn Maxwell',
    ],
  },
};

function getLineup(teamCode: string): { batters: readonly string[]; bowlers: readonly string[] } {
  const existing = TEAM_LINEUPS[teamCode.toUpperCase()];
  if (existing) {
    return existing;
  }
  return {
    batters: Array.from({ length: 11 }, (_, idx) => `${teamCode} Batter ${idx + 1}`),
    bowlers: Array.from({ length: 5 }, (_, idx) => `${teamCode} Bowler ${idx + 1}`),
  };
}

export interface ManualDeliveryInput {
  runsOffBat?: number;
  extras?: number;
  extraType?: ExtraType;
  isWicket?: boolean;
  wicketType?: string | null;
  batterName?: string;
  bowlerName?: string;
  commentary?: string | null;
}

export interface InningsEndPayload {
  matchId: string;
  innings: number;
  scorecard: InningsScorecard;
  nextInnings: number | null;
}

export type InningsEndHandler = (payload: InningsEndPayload) => Promise<void> | void;

export interface SimulatedStepResult {
  ball: Ball;
  scorecard: MatchScorecard;
  event: 'ball' | 'innings_end' | 'match_end';
  nextDelayMs: number;
  result?: string;
}

interface DeliveryDraft {
  isLegal: boolean;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  isWicket: boolean;
  wicketType: string | null;
  batterName: string;
  bowlerName: string;
  commentary: string;
}

interface BattingState {
  striker: string;
  nonStriker: string;
  bowler: string;
  legalBalls: number;
  nextOver: number;
  nextBallInOver: number;
}

interface MatchRunner {
  timer: NodeJS.Timeout | null;
  stopped: boolean;
  pendingReset: boolean;
}

const inningsEndHandlers = new Set<InningsEndHandler>();
const runners = new Map<string, MatchRunner>();
const matchLocks = new Map<string, Promise<unknown>>();

export function registerOnInningsEnd(handler: InningsEndHandler): () => void {
  inningsEndHandlers.add(handler);
  return () => {
    inningsEndHandlers.delete(handler);
  };
}

async function runOnInningsEndHooks(payload: InningsEndPayload): Promise<void> {
  for (const handler of inningsEndHandlers) {
    try {
      await handler(payload);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.error('onInningsEnd hook failed', {
        matchId: payload.matchId,
        innings: payload.innings,
        error: message,
      });
    }
  }
}

function withMatchLock<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
  const previous = matchLocks.get(matchId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(fn);
  const tracked = next.finally(() => {
    if (matchLocks.get(matchId) === tracked) {
      matchLocks.delete(matchId);
    }
  });
  matchLocks.set(matchId, tracked);
  return next;
}

function shouldRotateStrikeForRuns(ball: {
  extraType: ExtraType;
  runsOffBat: number;
  extras: number;
}): boolean {
  if (ball.extraType === 'WIDE' || ball.extraType === 'NO_BALL') {
    const runningExtras = Math.max(0, ball.extras - 1);
    return (ball.runsOffBat + runningExtras) % 2 === 1;
  }
  return (ball.runsOffBat + ball.extras) % 2 === 1;
}

function deriveBattingState(
  inningsBalls: readonly Ball[],
  battingLineup: readonly string[],
  bowlingLineup: readonly string[],
): BattingState {
  let striker = battingLineup[0] ?? 'Batter 1';
  let nonStriker = battingLineup[1] ?? 'Batter 2';
  let nextBatterIdx = 2;
  let legalBalls = 0;

  for (const ball of inningsBalls) {
    if (ball.isWicket) {
      const replacement = battingLineup[nextBatterIdx] ?? `Batter ${nextBatterIdx + 1}`;
      nextBatterIdx += 1;
      if (ball.batterName === nonStriker) {
        nonStriker = replacement;
      } else {
        striker = replacement;
      }
    }

    if (shouldRotateStrikeForRuns(ball)) {
      const temp = striker;
      striker = nonStriker;
      nonStriker = temp;
    }

    if (ball.isLegal && isLegalExtraType(ball.extraType)) {
      legalBalls += 1;
      if (legalBalls % 6 === 0) {
        const temp = striker;
        striker = nonStriker;
        nonStriker = temp;
      }
    }
  }

  const nextOver = Math.floor(legalBalls / 6) + 1;
  const nextBallInOver = (legalBalls % 6) + 1;
  const bowler = bowlingLineup[(nextOver - 1) % bowlingLineup.length] ?? 'Bowler 1';

  return {
    striker,
    nonStriker,
    bowler,
    legalBalls,
    nextOver,
    nextBallInOver,
  };
}

function pickRandom<T>(items: readonly T[]): T {
  const index = Math.floor(Math.random() * items.length);
  return items[index] ?? items[0]!;
}

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'run out', 'stumped'] as const;

function buildCommentary(draft: Omit<DeliveryDraft, 'commentary'>): string {
  const { batterName, bowlerName, extraType, runsOffBat, extras, isWicket, wicketType } = draft;

  if (isWicket) {
    return `WICKET! ${batterName} is out (${wicketType ?? 'out'}) off ${bowlerName}.`;
  }
  if (extraType === 'WIDE') {
    return extras > 1
      ? `WIDE + ${extras - 1}! ${bowlerName} strays way down leg side.`
      : `WIDE! ${bowlerName} drifts outside the tramline.`;
  }
  if (extraType === 'NO_BALL') {
    return runsOffBat > 0
      ? `NO BALL! ${batterName} cashes in for ${runsOffBat} off ${bowlerName}.`
      : `NO BALL! ${bowlerName} oversteps the popping crease.`;
  }
  if (extraType === 'BYE') {
    return `${extras} bye(s) sneak past the keeper off ${bowlerName}.`;
  }
  if (extraType === 'LEG_BYE') {
    return `${extras} leg bye(s) off the pads from ${bowlerName}.`;
  }
  if (runsOffBat === 6) {
    return `SIX! ${batterName} launches ${bowlerName} deep into the stands!`;
  }
  if (runsOffBat === 4) {
    return `FOUR! ${batterName} threads the gap off ${bowlerName}.`;
  }
  if (runsOffBat === 0) {
    return `Dot ball. ${bowlerName} keeps it tight to ${batterName}.`;
  }
  return `${runsOffBat} run${runsOffBat === 1 ? '' : 's'} taken by ${batterName} off ${bowlerName}.`;
}

function generateDelivery(
  batterName: string,
  bowlerName: string,
  manual?: ManualDeliveryInput,
): DeliveryDraft {
  if (manual) {
    const extraType: ExtraType = manual.extraType ?? 'NONE';
    const isLegal = isLegalExtraType(extraType);
    const runsOffBat = manual.runsOffBat ?? 0;
    const defaultExtras = extraType === 'WIDE' || extraType === 'NO_BALL' ? 1 : 0;
    const extras = manual.extras ?? defaultExtras;
    const isWicket = manual.isWicket ?? false;
    const wicketType = isWicket ? (manual.wicketType ?? 'caught') : null;
    const resolvedBatter = manual.batterName ?? batterName;
    const resolvedBowler = manual.bowlerName ?? bowlerName;

    const baseDraft = {
      isLegal,
      runsOffBat,
      extras,
      extraType,
      isWicket,
      wicketType,
      batterName: resolvedBatter,
      bowlerName: resolvedBowler,
    };

    return {
      ...baseDraft,
      commentary:
        manual.commentary && manual.commentary.length > 0
          ? manual.commentary
          : buildCommentary(baseDraft),
    };
  }

  const roll = Math.random();
  let extraType: ExtraType = 'NONE';
  let runsOffBat = 0;
  let extras = 0;
  let isWicket = false;
  let wicketType: string | null = null;

  if (roll < 0.06) {
    extraType = 'WIDE';
    extras = 1;
  } else if (roll < 0.09) {
    extraType = 'NO_BALL';
    extras = 1;
    runsOffBat = pickRandom([0, 0, 1, 1, 4, 6]);
  } else if (roll < 0.105) {
    extraType = 'BYE';
    extras = pickRandom([1, 2]);
  } else if (roll < 0.12) {
    extraType = 'LEG_BYE';
    extras = pickRandom([1, 2]);
  } else if (roll < 0.18) {
    isWicket = true;
    wicketType = pickRandom(WICKET_TYPES);
  } else if (roll < 0.48) {
    runsOffBat = 0;
  } else if (roll < 0.75) {
    runsOffBat = 1;
  } else if (roll < 0.85) {
    runsOffBat = 2;
  } else if (roll < 0.86) {
    runsOffBat = 3;
  } else if (roll < 0.96) {
    runsOffBat = 4;
  } else {
    runsOffBat = 6;
  }

  const baseDraft = {
    isLegal: isLegalExtraType(extraType),
    runsOffBat,
    extras,
    extraType,
    isWicket,
    wicketType,
    batterName,
    bowlerName,
  };

  return {
    ...baseDraft,
    commentary: buildCommentary(baseDraft),
  };
}

function isInningsComplete(
  inningsScorecard: InningsScorecard,
  oversPerInnings: number,
  target: number | null,
): boolean {
  if (inningsScorecard.wickets >= MAX_WICKETS) {
    return true;
  }
  if (inningsScorecard.legalBalls >= oversPerInnings * 6) {
    return true;
  }
  if (target !== null && inningsScorecard.totalRuns >= target) {
    return true;
  }
  return false;
}

function computeMatchResult(
  match: Pick<Match, 'teamA' | 'teamB'>,
  innings1: InningsScorecard,
  innings2: InningsScorecard,
): string {
  if (innings2.totalRuns > innings1.totalRuns) {
    const wicketsRemaining = Math.max(1, MAX_WICKETS - innings2.wickets);
    return `${match.teamB} won by ${wicketsRemaining} wicket${wicketsRemaining === 1 ? '' : 's'}`;
  }
  if (innings2.totalRuns === innings1.totalRuns) {
    return 'Match tied';
  }
  const runMargin = innings1.totalRuns - innings2.totalRuns;
  return `${match.teamA} won by ${runMargin} run${runMargin === 1 ? '' : 's'}`;
}

async function ensureDemoMatch(): Promise<Match> {
  return prisma.match.upsert({
    where: { id: DEMO_MATCH_ID },
    update: {},
    create: {
      id: DEMO_MATCH_ID,
      title: 'India vs Australia — Live Demo',
      teamA: 'IND',
      teamB: 'AUS',
      status: 'LIVE',
      currentInnings: 1,
      currentOver: 0,
    },
  });
}

export async function resetMatchSimulation(matchId: string): Promise<{
  match: Match;
  scorecard: MatchScorecard;
}> {
  return withMatchLock(matchId, async () => {
    const existing = await prisma.match.findUnique({ where: { id: matchId } });
    if (!existing) {
      throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
    }

    const match = await prisma.$transaction(async (tx) => {
      await tx.ball.deleteMany({ where: { matchId } });
      await tx.prediction.deleteMany({ where: { matchId } });
      return tx.match.update({
        where: { id: matchId },
        data: {
          status: 'LIVE',
          currentInnings: 1,
          currentOver: 0,
        },
      });
    });

    const runner = runners.get(matchId);
    if (runner) {
      runner.pendingReset = false;
    }

    emitMatchEvent({ type: 'match_reset', matchId });
    publishMatchMessage(matchId, { type: 'leaderboard', matchId, entries: [] });
    logger.info('Match simulation reset', { matchId });

    return {
      match,
      scorecard: computeMatchScorecard([]),
    };
  });
}

export async function simulateNextBall(
  matchId: string,
  options?: {
    oversPerInnings?: number;
    manualDelivery?: ManualDeliveryInput;
  },
): Promise<SimulatedStepResult> {
  const oversPerInnings = options?.oversPerInnings ?? DEFAULT_OVERS_PER_INNINGS;

  return withMatchLock(matchId, async () => {
    const match = await prisma.match.findUnique({ where: { id: matchId } });
    if (!match) {
      throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
    }

    const existingBalls = await prisma.ball.findMany({
      where: { matchId },
      orderBy: { seq: 'asc' },
    });

    const currentCard = computeMatchScorecard(existingBalls);
    const innings1Before = currentCard.innings.find((item) => item.innings === 1);
    const innings2Before = currentCard.innings.find((item) => item.innings === 2);

    const innings1Done = innings1Before
      ? isInningsComplete(innings1Before, oversPerInnings, null)
      : false;
    const targetBefore = innings1Before ? innings1Before.totalRuns + 1 : null;
    const innings2Done = innings2Before
      ? isInningsComplete(innings2Before, oversPerInnings, targetBefore)
      : false;

    if (match.status === 'COMPLETED' || innings2Done) {
      throw new AppError(
        409,
        'MATCH_COMPLETED',
        `Match '${matchId}' is completed. Reset the simulation to start again.`,
      );
    }

    const activeInnings = innings1Done ? 2 : 1;
    const battingTeam = activeInnings === 1 ? match.teamA : match.teamB;
    const bowlingTeam = activeInnings === 1 ? match.teamB : match.teamA;

    const inningsBalls = existingBalls.filter((ball) => ball.innings === activeInnings);
    const battingState = deriveBattingState(
      inningsBalls,
      getLineup(battingTeam).batters,
      getLineup(bowlingTeam).bowlers,
    );

    const draft = generateDelivery(
      battingState.striker,
      battingState.bowler,
      options?.manualDelivery,
    );

    const lastBall = existingBalls[existingBalls.length - 1];
    const nextSeq = lastBall ? lastBall.seq + 1 : 1;
    const newLegalBallsInInnings = battingState.legalBalls + (draft.isLegal ? 1 : 0);
    // Track the active 1-indexed over so prediction locking (`over <= currentOver`) locks as soon as ball 1 is bowled.
    const activeOverAfter = battingState.nextOver;

    const allBallsPreview = [
      ...existingBalls,
      {
        seq: nextSeq,
        innings: activeInnings,
        over: battingState.nextOver,
        ballInOver: battingState.nextBallInOver,
        isLegal: draft.isLegal,
        runsOffBat: draft.runsOffBat,
        extras: draft.extras,
        extraType: draft.extraType,
        isWicket: draft.isWicket,
        wicketType: draft.wicketType,
        batterName: draft.batterName,
        bowlerName: draft.bowlerName,
        commentary: draft.commentary,
      },
    ];

    const updatedScorecard = computeMatchScorecard(allBallsPreview);
    const updatedInningsCard = computeInningsScorecard(allBallsPreview, activeInnings);
    const targetAfter = activeInnings === 2 ? updatedScorecard.target : null;
    const finishedInnings = isInningsComplete(updatedInningsCard, oversPerInnings, targetAfter);
    const finishedMatch = activeInnings === 2 && finishedInnings;

    const createdBall = await prisma.$transaction(async (tx) => {
      const ball = await tx.ball.create({
        data: {
          matchId,
          seq: nextSeq,
          innings: activeInnings,
          over: battingState.nextOver,
          ballInOver: battingState.nextBallInOver,
          isLegal: draft.isLegal,
          runsOffBat: draft.runsOffBat,
          extras: draft.extras,
          extraType: draft.extraType,
          isWicket: draft.isWicket,
          wicketType: draft.wicketType,
          batterName: draft.batterName,
          bowlerName: draft.bowlerName,
          commentary: draft.commentary,
        },
      });

      await tx.match.update({
        where: { id: matchId },
        data: {
          currentInnings: activeInnings,
          currentOver: activeOverAfter,
          status: finishedMatch ? 'COMPLETED' : 'LIVE',
        },
      });

      return ball;
    });

    emitMatchEvent({
      type: 'ball',
      matchId,
      ball: createdBall,
      scorecard: updatedScorecard,
    });

    const overCompleted = draft.isLegal && newLegalBallsInInnings % 6 === 0;
    if (overCompleted || finishedInnings) {
      const overRuns =
        updatedInningsCard.overTotals.find((entry) => entry.over === createdBall.over)?.runs ?? 0;
      try {
        await scorePredictionsForOver(matchId, activeInnings, createdBall.over, overRuns);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error('Failed to score predictions for over', {
          matchId,
          innings: activeInnings,
          over: createdBall.over,
          error: message,
        });
      }
    }

    if (finishedMatch) {
      const innings1Final =
        updatedScorecard.innings.find((item) => item.innings === 1) ?? updatedInningsCard;
      const result = computeMatchResult(match, innings1Final, updatedInningsCard);

      await runOnInningsEndHooks({
        matchId,
        innings: activeInnings,
        scorecard: updatedInningsCard,
        nextInnings: null,
      });

      emitMatchEvent({
        type: 'innings_end',
        matchId,
        innings: activeInnings,
        scorecard: updatedInningsCard,
        nextInnings: null,
      });

      emitMatchEvent({
        type: 'match_end',
        matchId,
        result,
        scorecard: updatedScorecard,
      });

      logger.info('Match completed by simulator', { matchId, result, lastSeq: createdBall.seq });

      return {
        ball: createdBall,
        scorecard: updatedScorecard,
        event: 'match_end',
        nextDelayMs: MATCH_RESET_DELAY_MS,
        result,
      };
    }

    if (finishedInnings) {
      await runOnInningsEndHooks({
        matchId,
        innings: activeInnings,
        scorecard: updatedInningsCard,
        nextInnings: 2,
      });

      emitMatchEvent({
        type: 'innings_end',
        matchId,
        innings: activeInnings,
        scorecard: updatedInningsCard,
        nextInnings: 2,
      });

      logger.info('Innings ended; pausing before next innings', {
        matchId,
        innings: activeInnings,
        totalRuns: updatedInningsCard.totalRuns,
        wickets: updatedInningsCard.wickets,
        overs: updatedInningsCard.overs,
      });

      return {
        ball: createdBall,
        scorecard: updatedScorecard,
        event: 'innings_end',
        nextDelayMs: INNINGS_BREAK_MS,
      };
    }

    return {
      ball: createdBall,
      scorecard: updatedScorecard,
      event: 'ball',
      nextDelayMs: BALL_INTERVAL_MS,
    };
  });
}

function scheduleNextTick(matchId: string, delayMs: number): void {
  const runner = runners.get(matchId);
  if (!runner || runner.stopped) {
    return;
  }

  if (runner.timer) {
    clearTimeout(runner.timer);
  }

  runner.timer = setTimeout(() => {
    void runTick(matchId);
  }, delayMs);
  runner.timer.unref();
}

async function runTick(matchId: string): Promise<void> {
  const runner = runners.get(matchId);
  if (!runner || runner.stopped) {
    return;
  }

  let nextDelayMs = BALL_INTERVAL_MS;

  try {
    if (matchId === DEMO_MATCH_ID) {
      await ensureDemoMatch();
    }

    if (runner.pendingReset) {
      await resetMatchSimulation(matchId);
      nextDelayMs = BALL_INTERVAL_MS;
    } else {
      const outcome = await simulateNextBall(matchId);
      nextDelayMs = outcome.nextDelayMs;
      if (outcome.event === 'match_end') {
        runner.pendingReset = true;
      }
    }
  } catch (error) {
    if (error instanceof AppError && error.code === 'MATCH_COMPLETED') {
      runner.pendingReset = true;
      nextDelayMs = MATCH_RESET_DELAY_MS;
    } else {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn('Simulator tick failed; will retry', { matchId, error: message });
      nextDelayMs = BALL_INTERVAL_MS;
    }
  }

  scheduleNextTick(matchId, nextDelayMs);
}

export function startMatchSimulation(matchId: string): void {
  const existing = runners.get(matchId);
  if (existing && !existing.stopped) {
    return;
  }

  const runner: MatchRunner = {
    timer: null,
    stopped: false,
    pendingReset: false,
  };
  runners.set(matchId, runner);

  logger.info('Starting match simulator', {
    matchId,
    oversPerInnings: DEFAULT_OVERS_PER_INNINGS,
    ballIntervalMs: BALL_INTERVAL_MS,
  });

  scheduleNextTick(matchId, BALL_INTERVAL_MS);
}

export function stopMatchSimulation(matchId: string): void {
  const runner = runners.get(matchId);
  if (!runner) {
    return;
  }
  runner.stopped = true;
  if (runner.timer) {
    clearTimeout(runner.timer);
    runner.timer = null;
  }
  runners.delete(matchId);
  logger.info('Stopped match simulator', { matchId });
}

export function isMatchSimulationRunning(matchId: string): boolean {
  const runner = runners.get(matchId);
  return Boolean(runner && !runner.stopped);
}

export function startDemoSimulator(): void {
  startMatchSimulation(DEMO_MATCH_ID);
}

export function stopDemoSimulator(): void {
  for (const matchId of Array.from(runners.keys())) {
    stopMatchSimulation(matchId);
  }
}
