import { describe, expect, test } from 'bun:test';
import { healthResponseSchema } from '@agent-studio/shared';
import {
  CLAUDE_AUTH_MESSAGES,
  DB_ERROR_MESSAGE,
  evaluateHealth,
  RUNNER_STALE_AFTER_MS,
} from '../src/health/evaluate.ts';
import type { HealthInput, HeartbeatSnapshot } from '../src/health/evaluate.ts';

const DB_NOW = new Date('2026-11-30T12:00:00.000Z');
const API_NOW = new Date('2026-11-30T12:00:00.250Z');

function ago(ms: number): Date {
  return new Date(DB_NOW.getTime() - ms);
}

function storedAuth(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    status: 'ok',
    authMethod: 'claude.ai',
    loginExpiresAt: '2026-12-31T00:00:00.000Z',
    checkedAt: '2026-11-30T11:59:30.000Z',
    message: null,
    ...overrides,
  };
}

function heartbeat(ageMs: number, claudeAuth: unknown = storedAuth()): HeartbeatSnapshot {
  return { lastSeenAt: ago(ageMs), claudeAuth };
}

function evaluate(hb: HeartbeatSnapshot | null) {
  const input: HealthInput = { dbOk: true, dbNow: DB_NOW, heartbeat: hb, now: API_NOW };
  const result = evaluateHealth(input);
  // Every result must satisfy the shared response contract.
  expect(healthResponseSchema.parse(result.body)).toEqual(result.body);
  return result;
}

describe('evaluateHealth', () => {
  test('fresh heartbeat and ok login: everything ok, 200', () => {
    const { httpStatus, body } = evaluate(heartbeat(2_400));
    expect(httpStatus).toBe(200);
    expect(body).toEqual({
      status: 'ok',
      time: API_NOW.toISOString(),
      checks: {
        db: { status: 'ok', message: null },
        runner: { status: 'ok', lastSeenAt: ago(2_400).toISOString(), ageSeconds: 2 },
        claudeAuth: {
          status: 'ok',
          authMethod: 'claude.ai',
          loginExpiresAt: '2026-12-31T00:00:00.000Z',
          checkedAt: '2026-11-30T11:59:30.000Z',
          message: null,
        },
      },
    });
  });

  test('the threshold is 15 s: exactly 15 s is ok, anything older is stale', () => {
    expect(RUNNER_STALE_AFTER_MS).toBe(15_000);
    expect(evaluate(heartbeat(15_000)).body.checks.runner.status).toBe('ok');
    const { httpStatus, body } = evaluate(heartbeat(15_001));
    expect(httpStatus).toBe(200);
    expect(body.status).toBe('degraded');
    expect(body.checks.runner).toEqual({
      status: 'stale',
      lastSeenAt: ago(15_001).toISOString(),
      ageSeconds: 15,
    });
    // The last stored login state is still shown for a stale runner.
    expect(body.checks.claudeAuth.status).toBe('ok');
  });

  test('a heartbeat "from the future" counts as age 0 (never negative)', () => {
    const { body } = evaluate(heartbeat(-3_000));
    expect(body.checks.runner).toMatchObject({ status: 'ok', ageSeconds: 0 });
  });

  test('no heartbeat row: runner missing, claudeAuth unknown, degraded 200', () => {
    const { httpStatus, body } = evaluate(null);
    expect(httpStatus).toBe(200);
    expect(body.status).toBe('degraded');
    expect(body.checks.runner).toEqual({ status: 'missing', lastSeenAt: null, ageSeconds: null });
    expect(body.checks.claudeAuth).toEqual({
      status: 'unknown',
      authMethod: null,
      loginExpiresAt: null,
      checkedAt: null,
      message: CLAUDE_AUTH_MESSAGES.unknown,
    });
  });

  test('claude_auth null: claudeAuth unknown, degraded', () => {
    const { body } = evaluate(heartbeat(1_000, null));
    expect(body.status).toBe('degraded');
    expect(body.checks.runner.status).toBe('ok');
    expect(body.checks.claudeAuth.status).toBe('unknown');
  });

  test('not_logged_in: degraded with the exact SPEC 7.5 message', () => {
    const { httpStatus, body } = evaluate(
      heartbeat(1_000, storedAuth({ status: 'not_logged_in', authMethod: 'none' })),
    );
    expect(httpStatus).toBe(200);
    expect(body.status).toBe('degraded');
    expect(body.checks.claudeAuth).toMatchObject({
      status: 'not_logged_in',
      authMethod: 'none',
      message: 'Futtasd a `claude` parancsot a runner gépén, és jelentkezz be',
    });
  });

  test.each([
    ['unsupported_method', 'api_key'],
    ['error', null],
  ] as const)('%s: degraded with its own message', (status, authMethod) => {
    const { body } = evaluate(heartbeat(1_000, storedAuth({ status, authMethod })));
    expect(body.status).toBe('degraded');
    expect(body.checks.claudeAuth).toMatchObject({
      status,
      authMethod,
      message: CLAUDE_AUTH_MESSAGES[status],
    });
  });

  test('every non-ok status has a distinct Hungarian message; ok has none', () => {
    expect(CLAUDE_AUTH_MESSAGES.ok).toBeNull();
    const texts = ['not_logged_in', 'unsupported_method', 'error', 'unknown'].map(
      (status) => CLAUDE_AUTH_MESSAGES[status as keyof typeof CLAUDE_AUTH_MESSAGES],
    );
    expect(new Set(texts).size).toBe(4);
    for (const text of texts) expect(text).toEqual(expect.stringContaining('`claude`'));
  });

  test('only whitelisted fields are returned; the stored message is not passed through', () => {
    const { body } = evaluate(
      heartbeat(
        1_000,
        storedAuth({
          status: 'error',
          email: 'someone@example.invalid',
          configDirectory: '/home/someone/.claude',
          message: 'spawn /home/someone/.local/bin/claude ENOENT',
        }),
      ),
    );
    const raw = JSON.stringify(body);
    expect(raw).not.toContain('example.invalid');
    expect(raw).not.toContain('/home/someone');
    expect(Object.keys(body.checks.claudeAuth).sort()).toEqual([
      'authMethod',
      'checkedAt',
      'loginExpiresAt',
      'message',
      'status',
    ]);
  });

  test.each([
    ['a string', 'ok'],
    ['an unknown status', storedAuth({ status: 'logged_in' })],
    ['free text in authMethod', storedAuth({ authMethod: 'user someone@example.invalid' })],
    ['an overlong loginExpiresAt', storedAuth({ loginExpiresAt: 'x'.repeat(65) })],
    ['a non-ISO checkedAt', storedAuth({ checkedAt: 'yesterday' })],
    ['a missing checkedAt', storedAuth({ checkedAt: undefined })],
  ])('a malformed claude_auth (%s) is reported as unknown, not echoed', (_name, stored) => {
    const { body } = evaluate(heartbeat(1_000, stored));
    expect(body.checks.claudeAuth.status).toBe('unknown');
    expect(body.checks.claudeAuth.authMethod).toBeNull();
    expect(JSON.stringify(body)).not.toContain('example.invalid');
  });

  test('DB error: down, 503, the other checks unknown', () => {
    const { httpStatus, body } = evaluateHealth({ dbOk: false, now: API_NOW });
    expect(httpStatus).toBe(503);
    expect(healthResponseSchema.parse(body)).toEqual(body);
    expect(body).toEqual({
      status: 'down',
      time: API_NOW.toISOString(),
      checks: {
        db: { status: 'error', message: DB_ERROR_MESSAGE },
        runner: { status: 'unknown', lastSeenAt: null, ageSeconds: null },
        claudeAuth: {
          status: 'unknown',
          authMethod: null,
          loginExpiresAt: null,
          checkedAt: null,
          message: CLAUDE_AUTH_MESSAGES.unknown,
        },
      },
    });
  });
});
