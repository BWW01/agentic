import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rejection } from './helpers';
import { type HealthResponse, healthResponseSchema } from '@agent-studio/shared/health';
import { ApiError, type ApiClient, CLIENT_ERROR_CODES } from '../utils/api-client';
import { fetchHealth } from '../utils/health-fetch';
import { createPoller, type PollerTimers } from '../utils/poller';

const parse = (body: unknown): HealthResponse | null => {
  const result = healthResponseSchema.safeParse(body);
  return result.success ? result.data : null;
};

const downBody: HealthResponse = {
  status: 'down',
  time: '2026-12-01T10:00:00.000Z',
  checks: {
    db: { status: 'error', message: 'Database unreachable' },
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

const client = (result: () => unknown): ApiClient & { paths: string[] } => {
  const paths: string[] = [];
  return {
    paths,
    async request(path) {
      paths.push(path);
      return result();
    },
  };
};

describe('fetchHealth', () => {
  test('returns a valid 200 body', async () => {
    const ok = { ...downBody, status: 'degraded', checks: { ...downBody.checks } };
    const api = client(() => ok);
    expect(await fetchHealth(api, parse)).toEqual(ok as HealthResponse);
    expect(api.paths).toEqual(['/health']);
  });

  test('a 503 with a valid health body (DB down) is data', async () => {
    const api = client(() => {
      throw new ApiError({
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'm',
        body: downBody,
      });
    });
    expect(await fetchHealth(api, parse)).toEqual(downBody);
  });

  test('a proxy 503 without a health body rejects', async () => {
    const api = client(() => {
      throw new ApiError({ status: 503, code: CLIENT_ERROR_CODES.unavailable, message: 'm' });
    });
    expect((await rejection(fetchHealth(api, parse))).code).toBe(CLIENT_ERROR_CODES.unavailable);
  });

  test('other errors are passed on, even with a health-shaped body', async () => {
    const api = client(() => {
      throw new ApiError({ status: 500, code: 'HTTP_ERROR', message: 'm', body: downBody });
    });
    expect((await rejection(fetchHealth(api, parse))).status).toBe(500);
  });

  test('a 200 body outside the contract is INVALID_RESPONSE', async () => {
    const api = client(() => ({ status: 'ok' }));
    expect((await rejection(fetchHealth(api, parse))).code).toBe(
      CLIENT_ERROR_CODES.invalidResponse,
    );
  });
});

function fakeTimers() {
  const intervals = new Map<number, { callback: () => void; ms: number }>();
  const timeouts = new Map<number, { callback: () => void; ms: number }>();
  let next = 1;
  const timers: PollerTimers = {
    setInterval(callback, ms) {
      const id = next++;
      intervals.set(id, { callback, ms });
      return id;
    },
    clearInterval(handle) {
      intervals.delete(handle as number);
    },
    setTimeout(callback, ms) {
      const id = next++;
      timeouts.set(id, { callback, ms });
      return id;
    },
    clearTimeout(handle) {
      timeouts.delete(handle as number);
    },
  };
  const fire = () => intervals.forEach(({ callback }) => callback());
  const expire = () => {
    const pending = [...timeouts.values()];
    timeouts.clear();
    pending.forEach(({ callback }) => callback());
  };
  return { timers, intervals, timeouts, fire, expire };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A task that stays pending until its signal aborts (like a hanging fetch). */
function hangingTask() {
  const signals: AbortSignal[] = [];
  const task = (signal: AbortSignal) => {
    signals.push(signal);
    return new Promise<void>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason as Error));
    });
  };
  return { task, signals };
}

describe('createPoller', () => {
  test('runs at once, then on every tick, and stops', async () => {
    const { timers, intervals, fire } = fakeTimers();
    let runs = 0;
    const poller = createPoller(async () => void runs++, 5000, { timers });
    poller.start();
    expect(runs).toBe(1);
    expect([...intervals.values()].map((entry) => entry.ms)).toEqual([5000]);
    await flush();
    fire();
    await flush();
    expect(runs).toBe(2);
    poller.start();
    expect(intervals.size).toBe(1);
    poller.stop();
    expect(intervals.size).toBe(0);
  });

  test('skips a tick while the previous run is pending', async () => {
    const { timers, fire } = fakeTimers();
    let runs = 0;
    let release: () => void = () => undefined;
    const poller = createPoller(
      () => {
        runs++;
        return new Promise<void>((resolve) => (release = resolve));
      },
      1000,
      { timers },
    );
    poller.start();
    fire();
    expect(runs).toBe(1);
    release();
    await flush();
    fire();
    expect(runs).toBe(2);
  });

  test('a failing task does not stop the polling', async () => {
    const { timers, fire } = fakeTimers();
    let runs = 0;
    const poller = createPoller(
      async () => {
        runs++;
        throw new Error('boom');
      },
      1000,
      { timers },
    );
    poller.start();
    await flush();
    fire();
    await flush();
    expect(runs).toBe(2);
  });

  test('a hanging run is aborted after timeoutMs, and the next tick runs again', async () => {
    const { timers, timeouts, fire, expire } = fakeTimers();
    const { task, signals } = hangingTask();
    const poller = createPoller(task, 5000, { timers, timeoutMs: 4000 });
    poller.start();
    expect([...timeouts.values()].map((entry) => entry.ms)).toEqual([4000]);
    fire();
    expect(signals).toHaveLength(1);
    expire();
    expect(signals[0]?.aborted).toBe(true);
    await flush();
    fire();
    expect(signals).toHaveLength(2);
    expect(signals[1]?.aborted).toBe(false);
    poller.stop();
  });

  test('a finished run clears its timeout', async () => {
    const { timers, timeouts } = fakeTimers();
    const poller = createPoller(async () => undefined, 5000, { timers, timeoutMs: 4000 });
    poller.start();
    expect(timeouts.size).toBe(1);
    await flush();
    expect(timeouts.size).toBe(0);
    poller.stop();
  });

  test('stop() aborts the run in flight, and a restart runs at once', async () => {
    const { timers } = fakeTimers();
    const { task, signals } = hangingTask();
    const poller = createPoller(task, 5000, { timers, timeoutMs: 4000 });
    poller.start();
    poller.stop();
    expect(signals[0]?.aborted).toBe(true);
    await flush();
    poller.start();
    expect(signals).toHaveLength(2);
    expect(signals[1]?.aborted).toBe(false);
    poller.stop();
  });

  test('without timeoutMs no timeout is set', () => {
    const { timers, timeouts } = fakeTimers();
    const { task } = hangingTask();
    const poller = createPoller(task, 5000, { timers });
    poller.start();
    expect(timeouts.size).toBe(0);
    poller.stop();
  });
});

describe('fetchHealth with a signal', () => {
  test('passes the signal to the request', async () => {
    const seen: (AbortSignal | undefined)[] = [];
    const api: ApiClient = {
      async request(_path, options) {
        seen.push(options?.signal);
        return downBody;
      },
    };
    const controller = new AbortController();
    await fetchHealth(api, parse, controller.signal);
    expect(seen).toEqual([controller.signal]);
  });
});

describe('useHealth wiring (static: the composable needs Nuxt)', () => {
  const source = readFileSync(join(import.meta.dir, '..', 'composables', 'useHealth.ts'), 'utf8');
  const constant = (name: string) =>
    Number(new RegExp(`${name} = ([0-9_]+);`).exec(source)?.[1]?.replace(/_/g, ''));

  test('polls every 5 s with a timeout shorter than the interval', () => {
    expect(constant('HEALTH_REFRESH_MS')).toBe(5000);
    expect(constant('HEALTH_TIMEOUT_MS')).toBeGreaterThan(0);
    expect(constant('HEALTH_TIMEOUT_MS')).toBeLessThan(5000);
    expect(source).toContain('{ timeoutMs: HEALTH_TIMEOUT_MS }');
    expect(source).toContain('fetchHealth(api, parseHealth, signal)');
  });
});
