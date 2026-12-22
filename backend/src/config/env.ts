import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load backend-local .env first, then monorepo root .env (shell env vars take precedence).
dotenv.config({ path: resolve(import.meta.dirname, '../../.env') });
dotenv.config({ path: resolve(import.meta.dirname, '../../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  INSTANCE_ID: z.string().trim().min(1).default('node-1'),
  DATABASE_URL: z.string().trim().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().trim().min(1, 'REDIS_URL is required'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  LLM_API_KEY: z.string().trim().default(''),
  CORS_ORIGIN: z.string().trim().default('http://localhost:5173'),
});

export type Env = z.infer<typeof envSchema>;

function parseEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  return parsed.data;
}

export const env: Env = parseEnv();
