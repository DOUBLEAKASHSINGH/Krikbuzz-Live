import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { prisma } from '../lib/prisma.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error-handler.js';
import {
  fromPrismaBucket,
  getMatchLeaderboard,
  toPrismaBucket,
} from '../services/predictions.js';

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1, 'Match ID is required'),
});

const createPredictionSchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

export const predictionsRouter = Router();

predictionsRouter.post('/:id/predictions', requireAuth, async (req, res) => {
  const { id: matchId } = matchIdParamSchema.parse(req.params);
  const { innings, over, bucket } = createPredictionSchema.parse(req.body);
  const user = req.user;

  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required');
  }

  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: {
      id: true,
      status: true,
      currentInnings: true,
      currentOver: true,
    },
  });

  if (!match) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
  }

  if (match.status === 'COMPLETED') {
    throw new AppError(409, 'MATCH_COMPLETED', 'Cannot submit predictions for a completed match');
  }

  if (innings < match.currentInnings) {
    throw new AppError(409, 'OVER_LOCKED', 'Cannot predict a previous innings');
  }

  if (innings === match.currentInnings && over <= match.currentOver) {
    throw new AppError(
      409,
      'OVER_LOCKED',
      `Over ${over} in innings ${innings} has already started and is locked`,
    );
  }

  const startedBall = await prisma.ball.findFirst({
    where: {
      matchId,
      innings,
      over: { gte: over },
    },
    select: { id: true },
  });

  if (startedBall) {
    throw new AppError(
      409,
      'OVER_LOCKED',
      `Over ${over} in innings ${innings} has already started and is locked`,
    );
  }

  try {
    const created = await prisma.prediction.create({
      data: {
        matchId,
        userId: user.id,
        innings,
        over,
        bucket: toPrismaBucket(bucket),
      },
    });

    res.status(201).json({
      prediction: {
        id: created.id,
        matchId: created.matchId,
        userId: created.userId,
        innings: created.innings,
        over: created.over,
        bucket: fromPrismaBucket(created.bucket),
        pointsAwarded: created.pointsAwarded,
        createdAt: created.createdAt,
      },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(
        409,
        'DUPLICATE_PREDICTION',
        `You already submitted a prediction for innings ${innings}, over ${over}`,
      );
    }
    throw error;
  }
});

predictionsRouter.get('/:id/leaderboard', async (req, res) => {
  const { id: matchId } = matchIdParamSchema.parse(req.params);

  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
  }

  const leaderboard = await getMatchLeaderboard(matchId);
  res.status(200).json({ leaderboard });
});
