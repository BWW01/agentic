import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app.ts';
import type { HealthRepository } from '../src/health/repository.ts';
import { memoryLogger, testAuth } from './helpers.ts';

/** A repository whose calls are counted and can be switched between up and down. */
function controllableRepository() {
  const state = { calls: 0, up: true, release: null as (() => void) | null };
  const gate = () =>
    new Promise<void>((resolve) => {
      state.release = resolve;
    });
  const repository: HealthRepository = {
    dbNow: async () => {
      state.calls += 1;
      await gate();
      if (!state.up) throw new Error('synthetic db down');
      return new Date('2026-11-30T12:00:00.000Z');
    },
    heartbeat: async () => null,
  };
  return { state, repository };
}

function appWith(repository: HealthRepository) {
  const mem = memoryLogger();
  const app = createApp({
    healthRepository: repository,
    auth: testAuth().auth,
    logger: mem.logger,
  });
  return { app, mem };
}

describe('/health flood hardening (M0-T4 security 6.)', () => {
  test('concurrent requests share a single in-flight DB check', async () => {
    const { state, repository } = controllableRepository();
    const { app } = appWith(repository);
    const pending = Array.from({ length: 50 }, () => app.request('/health'));
    await Bun.sleep(10);
    expect(state.calls).toBe(1);
    state.release?.();
    const statuses = (await Promise.all(pending)).map((res) => res.status);
    expect(new Set(statuses)).toEqual(new Set([200]));
    // The next request after the check finished starts a fresh one.
    const next = app.request('/health');
    await Bun.sleep(10);
    expect(state.calls).toBe(2);
    state.release?.();
    expect((await next).status).toBe(200);
  });

  test('a failing DB is logged at warn once per outage, then at debug', async () => {
    const { state, repository } = controllableRepository();
    const { app, mem } = appWith(repository);
    const ask = async () => {
      const res = app.request('/health');
      await Bun.sleep(5);
      state.release?.();
      return (await res).status;
    };
    state.up = false;
    expect(await ask()).toBe(503);
    expect(await ask()).toBe(503);
    expect(await ask()).toBe(503);
    state.up = true;
    expect(await ask()).toBe(200);
    state.up = false;
    expect(await ask()).toBe(503);
    const levels = mem
      .records()
      .filter((record) => record.msg === 'health: database check failed')
      .map((record) => record.level);
    expect(levels).toEqual(['warn', 'debug', 'debug', 'warn']);
  });
});
