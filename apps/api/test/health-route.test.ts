import { describe, expect, test } from 'bun:test';
import { healthResponseSchema } from '@agent-studio/shared';
import type { ClaudeAuthCheck } from '@agent-studio/shared';
import { createApp } from '../src/app.ts';
import { NOT_LOGGED_IN_MESSAGE } from '../src/health/evaluate.ts';
import type { HeartbeatSnapshot } from '../src/health/evaluate.ts';
import { fakeHealthRepository, memoryLogger, testAuth } from './helpers.ts';

const DB_NOW = new Date('2026-11-30T12:00:00.000Z');
const API_NOW = new Date('2026-11-30T12:00:01.000Z');

function heartbeat(ageMs: number, claudeAuth: unknown): HeartbeatSnapshot {
  return { lastSeenAt: new Date(DB_NOW.getTime() - ageMs), claudeAuth };
}

const OK_AUTH: ClaudeAuthCheck = {
  status: 'ok',
  authMethod: 'claude.ai',
  loginExpiresAt: null,
  checkedAt: '2026-11-30T11:59:30.000Z',
  message: null,
};

function appWith(state: Parameters<typeof fakeHealthRepository>[0], healthTimeoutMs?: number) {
  const mem = memoryLogger();
  const app = createApp({
    healthRepository: fakeHealthRepository({ dbNow: DB_NOW, ...state }),
    auth: testAuth().auth,
    logger: mem.logger,
    clock: () => API_NOW,
    healthTimeoutMs,
  });
  return { app, mem };
}

async function getHealth(app: ReturnType<typeof createApp>) {
  const res = await app.request('/health');
  expect(res.headers.get('content-type')).toContain('application/json');
  const text = await res.text();
  return { res, text, body: healthResponseSchema.parse(JSON.parse(text)) };
}

describe('GET /health', () => {
  test('all green: 200 ok, matching the shared schema', async () => {
    const { app } = appWith({ heartbeat: heartbeat(3_000, OK_AUTH) });
    const { res, body } = await getHealth(app);
    expect(res.status).toBe(200);
    expect(body).toEqual({
      status: 'ok',
      time: API_NOW.toISOString(),
      checks: {
        db: { status: 'ok', message: null },
        runner: { status: 'ok', lastSeenAt: '2026-11-30T11:59:57.000Z', ageSeconds: 3 },
        claudeAuth: { ...OK_AUTH, message: null },
      },
    });
  });

  test('stale runner and not logged in: 200 degraded', async () => {
    const { app } = appWith({
      heartbeat: heartbeat(20_000, { ...OK_AUTH, status: 'not_logged_in', authMethod: 'none' }),
    });
    const { res, body } = await getHealth(app);
    expect(res.status).toBe(200);
    expect(body.status).toBe('degraded');
    expect(body.checks.runner.status).toBe('stale');
    expect(body.checks.claudeAuth.message).toBe(NOT_LOGGED_IN_MESSAGE);
  });

  test('DB error: 503 down, the error text is logged but not returned', async () => {
    const failure = new Error('connect ECONNREFUSED 127.0.0.1:5432 (synthetic-db-detail)');
    const { app, mem } = appWith({ fail: failure });
    const { res, text, body } = await getHealth(app);
    expect(res.status).toBe(503);
    expect(body.status).toBe('down');
    expect(body.checks.db.status).toBe('error');
    expect(body.checks.runner.status).toBe('unknown');
    expect(body.checks.claudeAuth.status).toBe('unknown');
    expect(text).not.toContain('synthetic-db-detail');
    expect(text).not.toContain('127.0.0.1');
    expect(mem.records()).toEqual([
      expect.objectContaining({ level: 'warn', msg: 'health: database check failed' }),
    ]);
  });

  test('a DB that does not answer in time counts as down (503)', async () => {
    const { app } = appWith({ hang: true }, 20);
    const started = performance.now();
    const { res, body } = await getHealth(app);
    expect(res.status).toBe(503);
    expect(body.status).toBe('down');
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  test('never returns e-mails, paths or env values', async () => {
    const { app } = appWith({
      heartbeat: heartbeat(1_000, {
        ...OK_AUTH,
        email: 'someone@example.invalid',
        orgName: 'Synthetic Org',
        configDirectory: '/home/someone/.claude',
        message: '/home/someone/.claude',
      }),
    });
    const { text } = await getHealth(app);
    expect(text).not.toContain('example.invalid');
    expect(text).not.toContain('Synthetic Org');
    expect(text).not.toContain('/home/');
    // No env value can be in the body. Only names are asserted: a failure never prints a value.
    const long = Object.entries(process.env).filter(
      ([n, v]) => n !== '_' && (v?.length ?? 0) >= 12,
    );
    expect(long.filter(([, v]) => text.includes(v ?? '')).map(([n]) => n)).toEqual([]);
  });

  test('HEAD /health answers with the status and no body', async () => {
    const { app } = appWith({ heartbeat: heartbeat(1_000, OK_AUTH) });
    const res = await app.request('/health', { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('');
  });
});
