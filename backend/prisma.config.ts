import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { defineConfig } from 'prisma/config';

// Load backend/.env first if present, then root .env (existing shell env vars always win).
dotenv.config({ path: resolve(import.meta.dirname, '.env') });
dotenv.config({ path: resolve(import.meta.dirname, '../.env') });

const databaseUrl = process.env['DATABASE_URL'];

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url:
      databaseUrl && databaseUrl.trim().length > 0
        ? databaseUrl
        : 'postgresql://krikbuzz:krikbuzz@localhost:5432/krikbuzz_live?schema=public',
  },
});
