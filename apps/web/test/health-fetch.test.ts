import { describe, expect, test } from 'bun:test';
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
  };
  const fire = () => intervals.forEach(({ callback }) => callback());
  return { timers, intervals, fire };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createPoller', () => {
  test('runs at once, then on every tick, and stops', async () => {
    const { timers, intervals, fire } = fakeTimers();
    let runs = 0;
    const poller = createPoller(async () => void runs++, 10_000, timers);
    poller.start();
    expect(runs).toBe(1);
    expect([...intervals.values()].map((entry) => entry.ms)).toEqual([10_000]);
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
      timers,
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
      timers,
    );
    poller.start();
    await flush();
    fire();
    await flush();
    expect(runs).toBe(2);
  });
});
