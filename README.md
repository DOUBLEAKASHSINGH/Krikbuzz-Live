# Krikbuzz Live

Real-time cricket scoring, commentary, over-by-over predictions, moderated fan chat, and grounded match Q&A built with a TypeScript monorepo.

- **Live URL**: _Deploy URL TBD (configure after deploying frontend & backend)_
- **Repository**: [github.com/DOUBLEAKASHSINGH/Krikbuzz-Live](https://github.com/DOUBLEAKASHSINGH/Krikbuzz-Live)

## Architecture

```mermaid
flowchart LR
  Fan["Mobile / Web PWA (React + Vite)"]
  LB["Load Balancer (HTTP + WS)"]
  N1["Backend Node 1 (Express + ws)"]
  N2["Backend Node 2 (Express + ws)"]
  Sim["Demo Ball Simulator"]
  PG["PostgreSQL 16 (Prisma)"]
  Redis["Redis 7 (Pub/Sub + Rate Limit)"]
  LLM["Groq / Gemini API"]

  Fan -- "REST /api/* & WS /ws?matchId=...&since=..." --> LB
  LB --> N1
  LB --> N2
  Sim -- "persist ball + seq" --> PG
  Sim -- "publish match:<id>" --> Redis
  N1 -- "read/write" --> PG
  N2 -- "read/write" --> PG
  N1 <-- "pub/sub match:*" --> Redis
  N2 <-- "pub/sub match:*" --> Redis
  N1 -- "moderation & /ask" --> LLM
```

## Key Design Notes

- **Zero-Gap Reconnect Replay**: On `/ws?matchId=<id>&since=<seq>`, each socket immediately registers in `BUFFERING` mode before querying PostgreSQL for balls with `seq > since`. It replays stored balls (`ORDER BY seq ASC`), tracks `lastSentSeq`, synchronously drains queued live events (dropping duplicates where `seq <= lastSentSeq` and forwarding non-ball events), resets `lastSentSeq` on `match_reset`, and switches to `LIVE` mode.
- **Grounded AI & Guardrails**:
  - **Fan Chat**: fast local pre-filter (zero-width stripping + leetspeak normalization + word-boundary matching) runs before synchronous Groq (`llama-3.1-8b-instant`) or Gemini (`gemini-3.5-flash-lite` Interactions API) JSON moderation, backed by an atomic Redis Lua sliding window (`5` messages / `10s` per user).
  - **Ask the Match**: enforces an out-of-scope and prompt-injection guardrail before grounding answers strictly in computed match scorecards, extras breakdowns, and recent deliveries (with deterministic fallback when `LLM_API_KEY` is unset).
- **Scaling to 100k Concurrent Fans**:
  - Run stateless Express + native `ws` instances behind an L7 load balancer with Redis Pub/Sub (`match:<matchId>`) fanning out pre-serialized JSON payloads once per room.
  - At 100k+ sockets, shard match rooms across dedicated WS edge gateways, put Redis behind Cluster/Sentinel with sharded Pub/Sub channels (`SPUBLISH`/`SSUBSCRIBE`), add PostgreSQL read replicas + PgBouncer for replay bursts, and serve the PWA shell from a CDN.
- **Offline Scorecard PWA**: Caches the app shell with a service worker (`sw.js`), persists the latest scorecard and last 30 balls in `localStorage`, shows an offline banner when disconnected, and replays missed deliveries via `since=<lastSeq>` when connectivity returns.

## Local Setup

1. Copy environment variables and set a strong `JWT_SECRET` (plus optional `LLM_API_KEY` for Groq or Gemini):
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
4. Generate Prisma Client, apply migrations, and seed the admin account + `demo` match:
   ```bash
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```
   Default seeded admin credentials: `admin@krikbuzz.live` / `Admin@12345` (override via `SEED_ADMIN_PASSWORD`).
5. Start backend (`http://localhost:4000`, `ws://localhost:4000/ws`) and frontend (`http://localhost:5173`):
   ```bash
   npm run dev
   ```

## Scripts & Verification

### Unit Tests (no database or running server required)
Covers scorecard math (wides/no-balls, `0` legal balls, innings rollover), prediction scoring (`10`/`3`/`0`) + over-locking + leaderboard tie-breaking, and Ask the Match guardrails/grounding:
```bash
npm run test:unit
```

### Contract & Integration Tests (requires running backend, Postgres, Redis, and seed)
Covers `/api/health`, signup/login, `fan` vs `admin` `403` on `/simulate`, `/api/matches`, `/balls?since=0`, duplicate prediction `409`, chat moderation `422`, chat rate limit `429`, and `/ask`:
```bash
npm run test:contract
```
Override defaults with `BASE_URL`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD`.

### 50-Client Realtime Load & Reconnect Test
Spawns 50 concurrent WebSocket clients, asserts fan-out `p99 < 1000ms`, disconnects 10 clients mid-match for 10 seconds, reconnects them with `since=<theirLastSeq>`, and asserts strict ascending `seq` with zero gaps or duplicates:
```bash
WS_URL=ws://localhost:4000 npm run test:load
```
(Optional: `MATCH_ID=demo`.)

### Other Workspace Scripts
| Command | Description |
| --- | --- |
| `npm run typecheck` | Typecheck backend and frontend |
| `npm run build` | Build backend (`tsc`) and frontend (`vite build`) |
| `npm run db:studio` | Open Prisma Studio |
| `npm run infra:up` / `infra:down` | Start or stop Docker Compose services |

## Deployment Checklist
- Provision PostgreSQL 16 and Redis 7, and set `DATABASE_URL`, `REDIS_URL`, `JWT_SECRET`, `LLM_API_KEY`, `PORT`, `INSTANCE_ID`, and `CORS_ORIGIN`.
- Run `npm run db:generate` and `npm run db:deploy` (plus `npm run db:seed` on first boot).
- Build backend with `npm run build:backend` and run `npm run start --workspace=backend`.
- Build frontend with `npm run build:frontend` (setting `VITE_API_BASE_URL` and `VITE_WS_URL` if hosted on a different origin) and deploy `frontend/dist` to static/CDN hosting with SPA fallback to `/index.html`.
