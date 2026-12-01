import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq, sql } from 'drizzle-orm';
import { createDb, RUNNER_HEARTBEAT_ID, runnerHeartbeat } from '@agent-studio/db';
import type { DbHandle } from '@agent-studio/db';
import { healthResponseSchema } from '@agent-studio/shared';
import { createApp } from '../src/app.ts';
import { createDrizzleHealthRepository } from '../src/health/repository.ts';
import { memoryLogger, testAuth } from './helpers.ts';

describe('createDrizzleHealthRepository without a database', () => {
  // Port 1 on loopback: the connection is refused at once, no real database is involved.
  const UNREACHABLE = 'postgres://app@127.0.0.1:1/agent_studio_test';

  test('every method rejects when the DB is unreachable', async () => {
    const handle = createDb(UNREACHABLE, { max: 1 });
    const repository = createDrizzleHealthRepository(handle.db);
    await expect(repository.dbNow()).rejects.toThrow();
    await expect(repository.heartbeat()).rejects.toThrow();
    await handle.close(0);
  });

  test('GET /health with the real repository answers 503 down', async () => {
    const handle = createDb(UNREACHABLE, { max: 1 });
    const app = createApp({
      healthRepository: createDrizzleHealthRepository(handle.db),
      auth: testAuth().auth,
      logger: memoryLogger().logger,
    });
    const res = await app.request('/health');
    expect(res.status).toBe(503);
    expect(healthResponseSchema.parse(await res.json()).status).toBe('down');
    await handle.close(0);
  });
});

// ADR 0006: runs only against a dedicated, already migrated test database (`bun run test:db`,
// T3). Never uses DATABASE_URL.
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!TEST_DATABASE_URL) {
  console.info('[skip] Drizzle HealthRepository integration test: TEST_DATABASE_URL is not set');
}

describe.skipIf(!TEST_DATABASE_URL)('createDrizzleHealthRepository (integration)', () => {
  let handle: DbHandle;

  beforeAll(async () => {
    const url = String(TEST_DATABASE_URL);
    // The same guards as the T3 test helper: never touch a non-test or the development DB.
    if (!new URL(url).pathname.endsWith('_test') || url === process.env.DATABASE_URL) {
      throw new Error('TEST_DATABASE_URL must point to a separate *_test database');
    }
    handle = createDb(url, { max: 2 });
    await handle.db.delete(runnerHeartbeat).where(eq(runnerHeartbeat.id, RUNNER_HEARTBEAT_ID));
  });

  afterAll(async () => {
    await handle.db.delete(runnerHeartbeat).where(eq(runnerHeartbeat.id, RUNNER_HEARTBEAT_ID));
    await handle.close();
  });

  test('dbNow returns the database clock', async () => {
    const repository = createDrizzleHealthRepository(handle.db);
    const dbNow = await repository.dbNow();
    expect(Math.abs(dbNow.getTime() - Date.now())).toBeLessThan(60_000);
  });

  test('heartbeat is null without a row, then returns the stored row', async () => {
    const repository = createDrizzleHealthRepository(handle.db);
    expect(await repository.heartbeat()).toBeNull();

    const claudeAuth = {
      status: 'ok' as const,
      authMethod: 'claude.ai',
      loginExpiresAt: null,
      checkedAt: '2026-11-30T12:00:00.000Z',
      message: null,
    };
    await handle.db.insert(runnerHeartbeat).values({
      id: RUNNER_HEARTBEAT_ID,
      pid: 1,
      version: 'test',
      startedAt: sql`now()`,
      lastSeenAt: sql`now() - interval '2 seconds'`,
      claudeAuth,
    });

    const row = await repository.heartbeat();
    expect(row?.claudeAuth).toEqual(claudeAuth);
    expect(row?.lastSeenAt).toBeInstanceOf(Date);
    const age = (await repository.dbNow()).getTime() - (row?.lastSeenAt.getTime() ?? 0);
    expect(age).toBeGreaterThanOrEqual(2_000);
    expect(age).toBeLessThan(10_000);
  });
});
