import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../config/env.js';
import type { Role } from '../generated/prisma/enums.js';

const SALT_ROUNDS = 12;

export const apiRoleSchema = z.enum(['fan', 'admin']);
export type ApiRole = z.infer<typeof apiRoleSchema>;

const jwtPayloadSchema = z.object({
  sub: z.string().min(1),
  email: z.email(),
  name: z.string().min(1),
  role: apiRoleSchema,
  iat: z.number().optional(),
  exp: z.number().optional(),
});

export type AuthTokenPayload = z.infer<typeof jwtPayloadSchema>;

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: ApiRole;
}

export function toApiRole(role: Role): ApiRole {
  return role === 'ADMIN' ? 'admin' : 'fan';
}

export async function hashPassword(plainPassword: string): Promise<string> {
  return bcrypt.hash(plainPassword, SALT_ROUNDS);
}

export async function verifyPassword(plainPassword: string, passwordHash: string): Promise<boolean> {
  return bcrypt.compare(plainPassword, passwordHash);
}

export function signAuthToken(
  user: AuthenticatedUser,
  options: SignOptions = { expiresIn: '7d' },
): string {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    },
    env.JWT_SECRET,
    options,
  );
}

export function verifyAuthToken(token: string): AuthTokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  return jwtPayloadSchema.parse(decoded);
}
