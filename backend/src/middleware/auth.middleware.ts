import type { RequestHandler } from 'express';
import { verifyAuthToken } from '../lib/auth.js';
import { AppError } from './error-handler.js';

const BEARER_HEADER_PATTERN = /^Bearer\s+(\S+)$/i;

export const requireAuth: RequestHandler = (req, _res, next) => {
  const header = req.header('authorization');
  if (!header) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authorization header is required'));
    return;
  }

  const match = BEARER_HEADER_PATTERN.exec(header.trim());
  const token = match?.[1];
  if (!token) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authorization header must use Bearer token format'));
    return;
  }

  try {
    const payload = verifyAuthToken(token);
    req.user = {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      role: payload.role,
    };
    next();
  } catch {
    next(new AppError(401, 'INVALID_TOKEN', 'Invalid or expired authentication token'));
  }
};

export const requireAdmin: RequestHandler = (req, _res, next) => {
  if (!req.user) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required'));
    return;
  }

  if (req.user.role !== 'admin') {
    next(new AppError(403, 'FORBIDDEN', 'Admin access is required'));
    return;
  }

  next();
};
