# Krikbuzz Live

TypeScript monorepo for real-time cricket scoring and commentary, built with npm workspaces.

## Structure

- `backend/` — Node.js, TypeScript, Express, native `ws`, Prisma (PostgreSQL), `ioredis`, `zod`, `bcryptjs`, `jsonwebtoken`
- `frontend/` — Vite, React, TypeScript, Tailwind CSS (mobile-first)
- `docker-compose.yml` — PostgreSQL 16 and Redis 7 for local development
- `.env.example` — environment variable template

> Socket.IO is intentionally not used anywhere in this repository; real-time transport uses native WebSockets (`ws` on the server, browser `WebSocket` on the client).

## Quick Start

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start PostgreSQL 16 and Redis 7:
   ```bash
   npm run infra:up
   ```
4. Generate Prisma Client and apply migrations:
   ```bash
   npm run db:generate
   npm run db:migrate
   ```
5. Run backend (`http://localhost:4000`, `ws://localhost:4000/ws`) and frontend (`http://localhost:5173`):
   ```bash
   npm run dev
   ```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Run backend and frontend dev servers concurrently |
| `npm run dev:backend` | Run only backend dev server (`tsx watch`) |
| `npm run dev:frontend` | Run only frontend dev server (`vite`) |
| `npm run build` | Build backend and frontend |
| `npm run typecheck` | Run TypeScript type checking across workspaces |
| `npm run db:generate` | Generate Prisma Client |
| `npm run db:migrate` | Run Prisma migrations in development |
| `npm run infra:up` | Start PostgreSQL 16 and Redis 7 containers |
| `npm run infra:down` | Stop local Docker Compose services |

## Health Check

```http
GET /api/health
```

Returns HTTP `200`:

```json
{ "status": "ok" }
```
