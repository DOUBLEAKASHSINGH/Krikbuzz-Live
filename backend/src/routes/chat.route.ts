import { Router } from 'express';
import { z } from 'zod';
import { publishMatchMessage, type ChatMessagePayload } from '../lib/events.js';
import { prisma } from '../lib/prisma.js';
import { checkSlidingWindowRateLimit } from '../lib/rate-limit.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { AppError } from '../middleware/error-handler.js';
import { moderateChatMessage } from '../services/moderation.js';

const CHAT_RATE_LIMIT = 5;
const CHAT_RATE_WINDOW_MS = 10_000;
const CHAT_HISTORY_LIMIT = 50;

const matchIdParamSchema = z.object({
  id: z.string().trim().min(1, 'Match ID is required'),
});

const chatBodySchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Message text cannot be empty')
    .max(300, 'Message must be 300 characters or fewer'),
});

function toChatPayload(row: {
  id: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: Date;
}): ChatMessagePayload {
  return {
    id: row.id,
    userId: row.userId,
    userName: row.userName,
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  };
}

export const chatRouter = Router();

chatRouter.get('/:id/chat', async (req, res) => {
  const { id: matchId } = matchIdParamSchema.parse(req.params);

  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
  }

  const latest = await prisma.chatMessage.findMany({
    where: { matchId },
    orderBy: { createdAt: 'desc' },
    take: CHAT_HISTORY_LIMIT,
    select: {
      id: true,
      userId: true,
      userName: true,
      text: true,
      createdAt: true,
    },
  });

  res.status(200).json({
    messages: latest.reverse().map(toChatPayload),
  });
});

chatRouter.post('/:id/chat', requireAuth, async (req, res) => {
  const { id: matchId } = matchIdParamSchema.parse(req.params);
  const { text } = chatBodySchema.parse(req.body);
  const user = req.user;

  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required');
  }

  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });

  if (!match) {
    throw new AppError(404, 'MATCH_NOT_FOUND', `Match '${matchId}' not found`);
  }

  const allowedByRateLimit = await checkSlidingWindowRateLimit(
    `ratelimit:chat:${user.id}`,
    CHAT_RATE_LIMIT,
    CHAT_RATE_WINDOW_MS,
  );

  if (!allowedByRateLimit) {
    res.status(429).json({
      error: 'Rate limit exceeded. Max 5 messages per 10 seconds.',
    });
    return;
  }

  const moderation = await moderateChatMessage(text);
  if (!moderation.allowed) {
    res.status(422).json({
      error: 'Message blocked by moderation',
      reason: moderation.reason,
    });
    return;
  }

  const saved = await prisma.chatMessage.create({
    data: {
      matchId,
      userId: user.id,
      userName: user.name,
      text,
    },
    select: {
      id: true,
      userId: true,
      userName: true,
      text: true,
      createdAt: true,
    },
  });

  const message = toChatPayload(saved);
  publishMatchMessage(matchId, {
    type: 'chat',
    matchId,
    message,
  });

  res.status(201).json({ message });
});
