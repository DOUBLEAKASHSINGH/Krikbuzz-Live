import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';

const BASE_URL = (process.env['BASE_URL'] ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');
const ADMIN_EMAIL = process.env['ADMIN_EMAIL'] ?? 'admin@krikbuzz.live';
const ADMIN_PASSWORD = process.env['ADMIN_PASSWORD'] ?? process.env['SEED_ADMIN_PASSWORD'] ?? 'Admin@12345';

interface JsonResponse {
  status: number;
  body: Record<string, unknown>;
}

async function reqJson(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown; token?: string } = {},
): Promise<JsonResponse> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers['Authorization'] = `Bearer ${options.token}`;
  }

  const response = await fetch(`${BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
}

async function signupFan(label: string): Promise<{ token: string; email: string }> {
  const email = `contract-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  const res = await reqJson('/api/auth/signup', {
    method: 'POST',
    body: {
      email,
      password: 'TestPassword123!',
      name: `Contract ${label}`,
    },
  });
  assert.equal(res.status, 201, `Expected 201 signup for ${label}, got ${res.status}`);
  assert.equal(typeof res.body['token'], 'string');
  return { token: res.body['token'] as string, email };
}

describe('Krikbuzz Live API contract tests', () => {
  let fanToken = '';
  let fanEmail = '';
  let adminToken = '';

  before(async () => {
    try {
      const health = await reqJson('/api/health');
      assert.equal(health.status, 200);
      assert.deepEqual(health.body, { status: 'ok' });
    } catch (error) {
      throw new Error(
        `Backend must be running at ${BASE_URL} with Postgres, Redis, and seeded demo match before running contract tests. Original error: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    const fan = await signupFan('primary');
    fanToken = fan.token;
    fanEmail = fan.email;

    const adminLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    assert.equal(adminLogin.status, 200, 'Expected seeded admin account login to succeed');
    adminToken = adminLogin.body['token'] as string;
  });

  it('GET /api/health returns 200 { status: "ok" }', async () => {
    const res = await reqJson('/api/health');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { status: 'ok' });
  });

  it('POST /api/auth/login works for signed-up fan', async () => {
    const res = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: fanEmail, password: 'TestPassword123!' },
    });
    assert.equal(res.status, 200);
    assert.equal(typeof res.body['token'], 'string');
    const user = res.body['user'] as Record<string, unknown>;
    assert.equal(user['role'], 'fan');
  });

  it('POST /api/matches/demo/simulate rejects fan (403) and accepts admin', async () => {
    const fanRes = await reqJson('/api/matches/demo/simulate', {
      method: 'POST',
      token: fanToken,
      body: { action: 'next' },
    });
    assert.equal(fanRes.status, 403);

    const adminRes = await reqJson('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { action: 'next' },
    });
    assert.ok(
      adminRes.status === 201 || (adminRes.status === 409 && adminRes.body['error'] === 'MATCH_COMPLETED'),
      `Expected 201 or MATCH_COMPLETED 409, got ${adminRes.status}`,
    );
  });

  it('GET /api/matches returns demo match with scorecard', async () => {
    const res = await reqJson('/api/matches');
    assert.equal(res.status, 200);
    const matches = res.body['matches'] as Array<Record<string, unknown>>;
    assert.ok(Array.isArray(matches));
    const demo = matches.find((m) => m['id'] === 'demo');
    assert.ok(demo, 'Expected demo match in GET /api/matches');
    assert.ok(demo['scorecard']);
  });

  it('GET /api/matches/demo/balls?since=0 returns ordered balls', async () => {
    const res = await reqJson('/api/matches/demo/balls?since=0');
    assert.equal(res.status, 200);
    const balls = res.body['balls'] as Array<{ seq: number }>;
    assert.ok(Array.isArray(balls));
    for (let i = 1; i < balls.length; i += 1) {
      assert.ok(balls[i]!.seq > balls[i - 1]!.seq, 'Balls must be strictly ordered by seq ASC');
    }
  });

  it('POST /api/matches/demo/predictions enforces duplicate 409', async () => {
    const first = await reqJson('/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 2, over: 45, bucket: '6-10' },
    });
    assert.equal(first.status, 201);

    const duplicate = await reqJson('/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 2, over: 45, bucket: '11+' },
    });
    assert.equal(duplicate.status, 409);
  });

  it('POST /api/matches/demo/chat blocks abusive text (422)', async () => {
    const modFan = await signupFan('mod');
    const res = await reqJson('/api/matches/demo/chat', {
      method: 'POST',
      token: modFan.token,
      body: { text: 'you fucking idiot' },
    });
    assert.equal(res.status, 422);
    assert.equal(res.body['error'], 'Message blocked by moderation');
    assert.equal(typeof res.body['reason'], 'string');
  });

  it('POST /api/matches/demo/chat enforces 5 messages / 10s rate limit (429)', async () => {
    const rateFan = await signupFan('rate');
    for (let i = 1; i <= 5; i += 1) {
      const ok = await reqJson('/api/matches/demo/chat', {
        method: 'POST',
        token: rateFan.token,
        body: { text: `Go team! Cheer #${i}` },
      });
      assert.equal(ok.status, 201, `Expected message ${i} to succeed, got ${ok.status}`);
    }

    const blocked = await reqJson('/api/matches/demo/chat', {
      method: 'POST',
      token: rateFan.token,
      body: { text: 'Message #6 should hit rate limit' },
    });
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body['error'], 'Rate limit exceeded. Max 5 messages per 10 seconds.');

    const history = await reqJson('/api/matches/demo/chat');
    assert.equal(history.status, 200);
    assert.ok(Array.isArray(history.body['messages']));
  });

  it('POST /api/matches/demo/ask answers in-scope and refuses out-of-scope questions', async () => {
    const inScope = await reqJson('/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'Who is the top scorer?' },
    });
    assert.equal(inScope.status, 200);
    assert.equal(inScope.body['inScope'], true);
    assert.equal(typeof inScope.body['answer'], 'string');

    const outScope = await reqJson('/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'Write me a poem about pasta' },
    });
    assert.equal(outScope.status, 200);
    assert.equal(outScope.body['inScope'], false);
  });
});
