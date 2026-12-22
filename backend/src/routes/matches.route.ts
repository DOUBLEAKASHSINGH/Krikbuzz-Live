import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAdmin, requireAuth } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error-handler.js';
import { computeMatchScorecard } from '../services/scorecard.js';
import {
  resetMatchSimulation,
  simulateNextBall,
  startMatchSimulation,
  stopMatchSimulation,
} from '../services/simulator.js';

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1, 'Match ID is required'),
});

const sinceQuerySchema = z.object({
  since: z.coerce.number().int().min(0).default(0),
});

const manualDeliverySchema = z.object({
  runsOffBat: z.number().int().min(0).max(6).optional(),
  extras: z.number().int().min(0).max(10).optional(),
  extraType: z.enum(['NONE', 'WIDE', 'NO_BALL', 'BYE', 'LEG_BYE']).optional(),
  isWicket: z.boolean().optional(),
  wicketType: z.string().trim().min(1).max(40).nullable().optional(),
  batterName: z.string().trim().min(1).max(80).optional(),
  bowlerName: z.string().trim().min(1).max(80).optional(),
  commentary: z.string().trim().max(280).nullable().optional(),
});

const simulateBodySchema = z.object({
  action: z.enum(['next', 'start', 'reset', 'stop']).default('next'),
  delivery: manualDeliverySchema.optional(),
});

export const matchesRouter = Router();

matchesRouter.get('/', async (_req, res) => {
  const matches = await prisma.match.findMany({
    orderBy: { createdAt: 'asc' },
    include: {
      balls: {
        orderBy: { seq: 'asc' },
      },
    },
  });

  res.status(200).json({
    matches: matches.map((match) => ({
      id: match.id,
      title: match.title,
      teamA: match.teamA,
      teamB: match.teamB,
      status: match.status,
      currentInnings: match.currentInnings,
      currentOver: match.currentOver,
      createdAt: match.createdAt,
      scorecard: computeMatchScorecard(match.balls),
    })),
  });
});

matchesRouter.get('/:id/balls', async (req, res) => {
  const { id } = matchIdParamSchema.parse(req.params);
  const { since } = sinceQuerySchema.parse(req.query);

  const match = await prisma.match.findUnique({
    where: { id },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${id}' not found`);
  }

  const balls = await prisma.ball.findMany({
    where: {
      matchId: id,
      seq: { gt: since },
    },
    orderBy: { seq: 'asc' },
  });

  res.status(200).json({ balls });
});

matchesRouter.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
  const { id } = matchIdParamSchema.parse(req.params);
  const body = simulateBodySchema.parse(req.body ?? {});

  if (body.action === 'reset') {
    const resetResult = await resetMatchSimulation(id);
    res.status(200).json(resetResult);
    return;
  }

  if (body.action === 'start') {
    const match = await prisma.match.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!match) {
      throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${id}' not found`);
    }
    startMatchSimulation(id);
    res.status(200).json({ matchId: id, running: true });
    return;
  }

  if (body.action === 'stop') {
    stopMatchSimulation(id);
    res.status(200).json({ matchId: id, running: false });
    return;
  }

  const step = await simulateNextBall(id, {
    manualDelivery: body.delivery,
  });

  res.status(201).json({
    ball: step.ball,
    scorecard: step.scorecard,
    event: step.event,
    ...(step.result !== undefined ? { result: step.result } : {}),
  });
});
