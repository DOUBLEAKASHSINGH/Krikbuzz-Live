import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../middleware/error-handler.js';
import { answerMatchQuestion, toBallInputs } from '../services/ask.js';

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1, 'Match ID is required'),
});

const askBodySchema = z.object({
  question: z
    .string()
    .trim()
    .min(1, 'Question cannot be empty')
    .max(240, 'Question must be 240 characters or fewer'),
});

export const askRouter = Router();

askRouter.post('/:id/ask', async (req, res) => {
  const { id: matchId } = matchIdParamSchema.parse(req.params);
  const { question } = askBodySchema.parse(req.body);

  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: {
      id: true,
      title: true,
      teamA: true,
      teamB: true,
      status: true,
    },
  });

  if (!match) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
  }

  const balls = await prisma.ball.findMany({
    where: { matchId },
    orderBy: { seq: 'asc' },
  });

  const result = await answerMatchQuestion({ match, balls: toBallInputs(balls) }, question);
  res.status(200).json(result);
});
