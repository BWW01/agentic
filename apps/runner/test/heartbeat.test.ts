import { describe, expect, test } from 'bun:test';
import type { ClaudeAuthState } from '@agent-studio/db';
import {
  CLAUDE_AUTH_INTERVAL_MS,
  HEARTBEAT_INTERVAL_MS,
  startHeartbeatLoop,
} from '../src/heartbeat.ts';
import type { HeartbeatLoopDeps } from '../src/heartbeat.ts';
import type { HeartbeatRecord, HeartbeatRepository } from '../src/repository.ts';
import { deferred, fakeTimers, memoryLogger } from './helpers.ts';

const IDENTITY = { pid: 4242, version: '0.0.0', startedAt: new Date('2026-11-30T11:00:00.000Z') };

function authState(status: ClaudeAuthState['status'], minute = 0): ClaudeAuthState {
  return {
    status,
    authMethod: status === 'ok' ? 'claude.ai' : null,
    loginExpiresAt: null,
    checkedAt: new Date(Date.UTC(2026, 10, 30, 12, minute)).toISOString(),
    message: status === 'ok' ? null : 'synthetic message',
  };
}

/** Records every upsert; `failNext` makes the next n calls reject like a dead DB. */
function fakeRepository() {
  const writes: HeartbeatRecord[] = [];
  const state = { failNext: 0, hang: null as Promise<void> | null };
  const repository: HeartbeatRepository = {
    async upsert(record) {
      writes.push(record);
      if (state.hang !== null) await state.hang;
      if (state.failNext > 0) {
        state.failNext -= 1;
        throw new Error('synthetic: connect ECONNREFUSED 127.0.0.1:5432');
      }
    },
  };
  return { repository, writes, state };
}

function setup(
  overrides: Partial<HeartbeatLoopDeps> = {},
  initial: Partial<ReturnType<typeof fakeRepository>['state']> = {},
) {
  const repo = fakeRepository();
  Object.assign(repo.state, initial);
  const timers = fakeTimers();
  const log = memoryLogger();
  const checks: AbortSignal[] = [];
  const results: ClaudeAuthState[] = [authState('ok')];
  const loop = startHeartbeatLoop({
    repository: repo.repository,
    checkAuth: (signal) => {
      checks.push(signal);
      return Promise.resolve(
        results[Math.min(checks.length, results.length) - 1] ?? authState('ok'),
      );
    },
    logger: log.logger,
    identity: IDENTITY,
    timers,
    ...overrides,
  });
  return { loop, timers, log, checks, results, ...repo };
}

describe('startHeartbeatLoop: timing (ADR 0005)', () => {
  test('uses a 5 s heartbeat and a 60 s CLI check interval', () => {
    expect(HEARTBEAT_INTERVAL_MS).toBe(5_000);
    expect(CLAUDE_AUTH_INTERVAL_MS).toBe(60_000);
    const { loop, timers } = setup();
    expect(timers.active()).toEqual([5_000, 60_000]);
    loop.stop();
  });

  test('writes a heartbeat and runs the CLI check at once on start', async () => {
    const { loop, writes, checks } = setup();
    expect(writes).toHaveLength(1);
    expect(checks).toHaveLength(1);
    await loop.idle();
    // The finished check is written at once, without waiting for the next tick.
    expect(writes).toHaveLength(2);
    expect(writes[0]).toEqual({ ...IDENTITY, claudeAuth: null });
    expect(writes[1]).toEqual({ ...IDENTITY, claudeAuth: authState('ok') });
    loop.stop();
  });

  test('every heartbeat tick writes the latest CLI state; every check tick re-runs the CLI', async () => {
    const { loop, timers, writes, checks, results } = setup();
    results.push(authState('not_logged_in', 1));
    await loop.idle();

    timers.tick(HEARTBEAT_INTERVAL_MS);
    await loop.idle();
    expect(writes).toHaveLength(3);
    expect(writes[2]?.claudeAuth).toEqual(authState('ok'));
    expect(checks).toHaveLength(1);

    timers.tick(CLAUDE_AUTH_INTERVAL_MS);
    await loop.idle();
    expect(checks).toHaveLength(2);
    expect(writes.at(-1)?.claudeAuth).toEqual(authState('not_logged_in', 1));

    timers.tick(HEARTBEAT_INTERVAL_MS);
    await loop.idle();
    expect(writes.at(-1)?.claudeAuth).toEqual(authState('not_logged_in', 1));
    loop.stop();
  });

  test('custom intervals are honoured', () => {
    const { loop, timers } = setup({ heartbeatIntervalMs: 10, authIntervalMs: 20 });
    expect(timers.active()).toEqual([10, 20]);
    loop.stop();
  });
});

describe('startHeartbeatLoop: DB errors', () => {
  test('a failed write is logged and retried on the next tick; the loop keeps running', async () => {
    const { loop, timers, writes, log } = setup({}, { failNext: 3 });
    await loop.idle();
    expect(writes).toHaveLength(2);

    timers.tick(HEARTBEAT_INTERVAL_MS);
    await loop.idle();
    expect(writes).toHaveLength(3);

    timers.tick(HEARTBEAT_INTERVAL_MS);
    await loop.idle();
    expect(writes).toHaveLength(4);
    expect(timers.active()).toEqual([5_000, 60_000]);

    const records = log.records();
    const failures = records.filter(
      (r) => r.msg === 'heartbeat write failed, retrying on the next tick',
    );
    expect(failures).toHaveLength(3);
    expect(failures[0]).toMatchObject({ level: 'warn', err: { message: expect.any(String) } });
    expect(records.some((r) => r.msg === 'heartbeat write recovered')).toBe(true);
    loop.stop();
  });

  test('logs the wrapped driver error instead of the query wrapper', async () => {
    const log = memoryLogger();
    const cause = new Error('synthetic: connect ECONNREFUSED 127.0.0.1:1');
    const loop = startHeartbeatLoop({
      repository: {
        upsert: () => Promise.reject(new Error('Failed query: insert ... params: 1', { cause })),
      },
      checkAuth: () => new Promise(() => {}),
      logger: log.logger,
      identity: IDENTITY,
      timers: fakeTimers(),
    });
    await Bun.sleep(0);
    loop.stop();
    const [record] = log.records();
    expect(record).toMatchObject({ err: { message: cause.message } });
    expect(log.lines.join('')).not.toContain('Failed query');
  });

  test('writes never overlap: ticks during a hanging write collapse into one follow-up write', async () => {
    const hang = deferred<void>();
    const { loop, timers, writes, state } = setup(
      { checkAuth: () => new Promise(() => {}) },
      { hang: hang.promise },
    );
    expect(writes).toHaveLength(1);

    for (let i = 0; i < 5; i += 1) timers.tick(HEARTBEAT_INTERVAL_MS);
    expect(writes).toHaveLength(1);

    state.hang = null;
    hang.resolve();
    await Bun.sleep(0);
    await Bun.sleep(0);
    expect(writes).toHaveLength(2);
    loop.stop();
  });

  test('checks never overlap: a tick during a running check is skipped', async () => {
    const pending = deferred<ClaudeAuthState>();
    let calls = 0;
    const { loop, timers, writes } = setup({
      checkAuth: () => {
        calls += 1;
        return pending.promise;
      },
    });
    timers.tick(CLAUDE_AUTH_INTERVAL_MS);
    timers.tick(CLAUDE_AUTH_INTERVAL_MS);
    expect(calls).toBe(1);
    pending.resolve(authState('error'));
    await loop.idle();
    expect(writes.at(-1)?.claudeAuth).toEqual(authState('error'));
    timers.tick(CLAUDE_AUTH_INTERVAL_MS);
    expect(calls).toBe(2);
    loop.stop();
  });
});

describe('startHeartbeatLoop: logging', () => {
  test('logs CLI status changes with whitelisted fields only', async () => {
    const { loop, timers, log, results } = setup();
    results.push(authState('ok', 1), authState('not_logged_in', 2));
    await loop.idle();
    timers.tick(CLAUDE_AUTH_INTERVAL_MS);
    await loop.idle();
    timers.tick(CLAUDE_AUTH_INTERVAL_MS);
    await loop.idle();

    const changes = log.records().filter((r) => r.msg === 'claude auth status changed');
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ status: 'ok', authMethod: 'claude.ai', reason: null });
    expect(changes[1]).toMatchObject({ status: 'not_logged_in', authMethod: null });
    loop.stop();
  });

  test('an unexpected check rejection is logged without the error and the loop goes on', async () => {
    const secret = 'synthetic-cli-output synthetic-user@example.invalid';
    let calls = 0;
    const { loop, timers, log } = setup({
      checkAuth: () => {
        calls += 1;
        return Promise.reject(new Error(secret));
      },
    });
    await loop.idle();
    expect(log.records().some((r) => r.msg === 'claude auth check failed unexpectedly')).toBe(true);
    expect(log.lines.join('')).not.toContain('synthetic-cli-output');
    timers.tick(CLAUDE_AUTH_INTERVAL_MS);
    await loop.idle();
    expect(calls).toBe(2);
    loop.stop();
  });
});

describe('startHeartbeatLoop: stop', () => {
  test('cancels both timers, aborts a running check and writes nothing more', async () => {
    const pending = deferred<ClaudeAuthState>();
    let signal: AbortSignal | undefined;
    const { loop, timers, writes, log } = setup({
      checkAuth: (s) => {
        signal = s;
        return pending.promise;
      },
    });
    await Bun.sleep(0);
    const before = writes.length;

    loop.stop();
    expect(timers.active()).toEqual([]);
    expect(signal?.aborted).toBe(true);

    pending.resolve(authState('error'));
    await loop.idle();
    timers.tick(HEARTBEAT_INTERVAL_MS);
    expect(writes).toHaveLength(before);
    expect(log.records().some((r) => r.msg === 'claude auth status changed')).toBe(false);
    loop.stop();
  });

  test('a write failing after stop (pool closed) is not logged as a failure', async () => {
    const hang = deferred<void>();
    const { loop, state, log } = setup({}, { hang: hang.promise, failNext: 1 });
    loop.stop();
    state.hang = null;
    hang.resolve();
    await loop.idle();
    expect(log.records().some((r) => r.level === 'warn')).toBe(false);
  });
});
