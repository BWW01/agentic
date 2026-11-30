import { describe, expect, test } from 'bun:test';
import { CLAUDE_AUTH_STATUSES } from '@agent-studio/db/constants';
import {
  CLAUDE_AUTH_CHECK_STATUSES,
  healthResponseSchema,
  HEALTH_STATUSES,
  RUNNER_CHECK_STATUSES,
} from '../src/index.ts';
import type { HealthResponse } from '../src/index.ts';

const valid: HealthResponse = {
  status: 'ok',
  time: '2026-11-30T12:00:00.000Z',
  checks: {
    db: { status: 'ok', message: null },
    runner: { status: 'ok', lastSeenAt: '2026-11-30T11:59:58.000Z', ageSeconds: 2 },
    claudeAuth: {
      status: 'ok',
      authMethod: 'claude.ai',
      loginExpiresAt: null,
      checkedAt: '2026-11-30T11:59:30.000Z',
      message: null,
    },
  },
};

describe('healthResponseSchema', () => {
  test('the status lists match the contract (ADR 0005)', () => {
    expect([...HEALTH_STATUSES]).toEqual(['ok', 'degraded', 'down']);
    expect([...RUNNER_CHECK_STATUSES]).toEqual(['ok', 'stale', 'missing', 'unknown']);
    expect([...CLAUDE_AUTH_CHECK_STATUSES]).toEqual([
      'ok',
      'not_logged_in',
      'unsupported_method',
      'error',
      'unknown',
    ]);
    // Every status the runner may store is a valid check status.
    for (const status of CLAUDE_AUTH_STATUSES) {
      expect(CLAUDE_AUTH_CHECK_STATUSES).toContain(status);
    }
  });

  test('accepts a complete ok response', () => {
    expect(healthResponseSchema.parse(valid)).toEqual(valid);
  });

  test('accepts the db-down shape with all-null details', () => {
    const down = {
      status: 'down',
      time: '2026-11-30T12:00:00.000Z',
      checks: {
        db: { status: 'error', message: 'Az adatbázis nem érhető el' },
        runner: { status: 'unknown', lastSeenAt: null, ageSeconds: null },
        claudeAuth: {
          status: 'unknown',
          authMethod: null,
          loginExpiresAt: null,
          checkedAt: null,
          message: null,
        },
      },
    };
    expect(healthResponseSchema.safeParse(down).success).toBe(true);
  });

  test.each([
    ['unknown overall status', { ...valid, status: 'green' }],
    ['non-ISO time', { ...valid, time: 'yesterday' }],
    ['extra top-level key', { ...valid, email: 'x' }],
    [
      'extra key in a check',
      { ...valid, checks: { ...valid.checks, db: { status: 'ok', message: null, url: 'x' } } },
    ],
    [
      'negative age',
      { ...valid, checks: { ...valid.checks, runner: { ...valid.checks.runner, ageSeconds: -1 } } },
    ],
    [
      'fractional age',
      {
        ...valid,
        checks: { ...valid.checks, runner: { ...valid.checks.runner, ageSeconds: 1.5 } },
      },
    ],
    [
      'unknown claudeAuth status',
      {
        ...valid,
        checks: { ...valid.checks, claudeAuth: { ...valid.checks.claudeAuth, status: 'fine' } },
      },
    ],
    ['missing check', { ...valid, checks: { db: valid.checks.db, runner: valid.checks.runner } }],
  ])('rejects %s', (_name, body) => {
    expect(healthResponseSchema.safeParse(body).success).toBe(false);
  });
});
