import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';

const SALT_ROUNDS = 12;

const jwtPayloadSchema = z.object({
  sub: z.string().min(1),
  email: z.email(),
  iat: z.number().optional(),
  exp: z.number().optional(),
});

export type AuthTokenPayload = z.infer<typeof jwtPayloadSchema>;

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, SALT_ROUNDS);
}

export async function verifyPassword(plainPassword: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

export function signAuthToken(
  payload: Pick<AuthTokenPayload, 'sub' | 'email'>,
  options: SignOptions = { expiresIn: '7d' },
): string {
  return jwt.sign({ sub: payload.sub, email: payload.email }, env.JWT_SECRET, options);
}

export function verifyAuthToken(token: string): AuthTokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  return jwtPayloadSchema.parse(decoded);
}
