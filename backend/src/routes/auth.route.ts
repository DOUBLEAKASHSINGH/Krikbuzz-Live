import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import {
  hashPassword,
  signAuthToken,
  toApiRole,
  verifyPassword,
  type AuthenticatedUser,
} from '../lib/auth.js';
import { prisma } from '../lib/prisma.js';
import { AppError } from '../middleware/error-handler.js';

const emailSchema = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'));

const signupSchema = z.object({
  email: emailSchema,
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long'),
  name: z.string().trim().min(1, 'Name is required').max(100, 'Name is too long'),
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required').max(128, 'Password is too long'),
});

function buildAuthResponse(user: AuthenticatedUser): { token: string; user: AuthenticatedUser } {
  return {
    token: signAuthToken(user),
    user,
  };
}

export const authRouter = Router();

authRouter.post('/signup', async (req, res) => {
  const { email, password, name } = signupSchema.parse(req.body);
  const passwordHash = await hashPassword(password);

  try {
    const created = await prisma.user.create({
      data: {
        email,
        passwordHash,
        name,
        role: 'FAN',
      },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
      },
    });

    const user: AuthenticatedUser = {
      id: created.id,
      email: created.email,
      name: created.name,
      role: toApiRole(created.role),
    };

    res.status(201).json(buildAuthResponse(user));
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }
    throw error;
  }
});

authRouter.post('/login', async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);

  const existing = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      email: true,
      name: true,
      role: true,
      passwordHash: true,
    },
  });

  if (!existing) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const isValidPassword = await verifyPassword(password, existing.passwordHash);
  if (!isValidPassword) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const user: AuthenticatedUser = {
    id: existing.id,
    email: existing.email,
    name: existing.name,
    role: toApiRole(existing.role),
  };

  res.status(200).json(buildAuthResponse(user));
});
