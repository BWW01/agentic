import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app.ts';
import type { HealthRepository } from '../src/health/repository.ts';
import { fakeHealthRepository, memoryLogger, testAuth, withSession } from './helpers.ts';

const DB_NOW = new Date('2026-11-30T12:00:00.000Z');
const AUTH = {
  status: 'ok',
  authMethod: 'claude.ai',
  loginExpiresAt: null,
  checkedAt: '2026-11-30T11:59:59.000Z',
};

async function health(repo: HealthRepository, clock: () => Date = () => DB_NOW) {
  const app = createApp({
    healthRepository: repo,
    auth: testAuth().auth,
    logger: memoryLogger().logger,
    clock,
  });
  const res = await app.request('/health');
  return { res, body: (await res.json()) as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any -- test-only loose JSON
}

describe('GET /health edge cases (QA)', () => {
  test('only the heartbeat query failing (e.g. unmigrated table) is 503 down, not 500', async () => {
    const good = fakeHealthRepository({ dbNow: DB_NOW });
    const { res, body } = await health({
      dbNow: good.dbNow,
      heartbeat: () => Promise.reject(new Error('relation "runner_heartbeat" does not exist')),
    });
    expect(res.status).toBe(503);
    expect(body.status).toBe('down');
    expect(JSON.stringify(body)).not.toContain('runner_heartbeat"');
  });

  test('the runner age uses the DB clock: a skewed api clock changes nothing (15 s ok, 15.001 s stale)', async () => {
    const skewed = () => new Date(DB_NOW.getTime() + 6 * 3600_000);
    for (const [ageMs, status] of [
      [15_000, 'ok'],
      [15_001, 'stale'],
    ] as const) {
      const repo = fakeHealthRepository({
        dbNow: DB_NOW,
        heartbeat: { lastSeenAt: new Date(DB_NOW.getTime() - ageMs), claudeAuth: AUTH },
      });
      const { res, body } = await health(repo, skewed);
      expect(res.status).toBe(200);
      expect(body.checks.runner.status).toBe(status);
      expect(body.time).toBe(skewed().toISOString());
    }
  });

  test('a heartbeat far in the future is age 0, never a negative or NaN age', async () => {
    const repo = fakeHealthRepository({
      dbNow: DB_NOW,
      heartbeat: { lastSeenAt: new Date(DB_NOW.getTime() + 86_400_000), claudeAuth: AUTH },
    });
    const { body } = await health(repo);
    expect(body.checks.runner.ageSeconds).toBe(0);
  });

  // A route reading the body with `c.req.json()` instead of `parseJsonBody` (see
  // hardening.test.ts for the 400 path): still no parser text in the response or the log.
  test('malformed JSON read with c.req.json() never leaks the parser text', async () => {
    const mem = memoryLogger();
    const { auth, cookie } = testAuth();
    const app = createApp({ healthRepository: fakeHealthRepository({}), auth, logger: mem.logger });
    app.post('/probe', async (c) => c.json(await c.req.json()));
    const res = await withSession(app, cookie).request('/probe', {
      method: 'POST',
      body: '{badFakeToken',
    });
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain('JSON');
    expect(mem.lines.join('')).not.toContain('badFakeToken');
  });
});
