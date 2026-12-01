import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { eq, sql } from 'drizzle-orm';
import { createDb, RUNNER_HEARTBEAT_ID, runnerHeartbeat } from '@agent-studio/db';
import type { ClaudeAuthState, DbHandle } from '@agent-studio/db';
import { createDrizzleHeartbeatRepository, heartbeatUpsertQuery } from '../src/repository.ts';

// Port 1 on loopback: the connection is refused at once, no real database is involved.
const UNREACHABLE = 'postgres://app@127.0.0.1:1/agent_studio_test';

const CLAUDE_AUTH: ClaudeAuthState = {
  status: 'ok',
  authMethod: 'claude.ai',
  loginExpiresAt: '2026-12-20T17:04:11.000Z',
  checkedAt: '2026-11-30T12:00:00.000Z',
  message: null,
};

const RECORD = {
  pid: 4242,
  version: '0.0.0',
  startedAt: new Date('2026-11-30T11:00:00.000Z'),
  claudeAuth: CLAUDE_AUTH,
};

describe('heartbeatUpsertQuery', () => {
  test('upserts the single row and sets last_seen_at with the DB now()', async () => {
    const handle = createDb(UNREACHABLE, { max: 1 });
    const { sql: text, params } = heartbeatUpsertQuery(handle.db, RECORD).toSQL();

    expect(text).toStartWith('insert into "runner_heartbeat"');
    expect(text).toContain('on conflict ("id") do update set');
    expect(text).toContain('"last_seen_at" = now()');
    expect(text.match(/now\(\)/g)).toHaveLength(2);
    // last_seen_at is never a parameter: the runner clock only goes into started_at.
    const row = [4242, '0.0.0', '2026-11-30T11:00:00.000Z', JSON.stringify(CLAUDE_AUTH)];
    expect(params).toEqual([RUNNER_HEARTBEAT_ID, ...row, ...row]);
    await handle.close(0);
  });

  test('a missing CLI state is written as SQL null', async () => {
    const handle = createDb(UNREACHABLE, { max: 1 });
    const { params } = heartbeatUpsertQuery(handle.db, { ...RECORD, claudeAuth: null }).toSQL();
    expect(params.filter((param) => param === null)).toHaveLength(2);
    await handle.close(0);
  });

  test('the Drizzle repository rejects when the DB is unreachable', async () => {
    const handle = createDb(UNREACHABLE, { max: 1 });
    await expect(createDrizzleHeartbeatRepository(handle.db).upsert(RECORD)).rejects.toThrow();
    await handle.close(0);
  });
});

// ADR 0006: runs only against a dedicated, already migrated test database (`bun run test:db`,
// T3). Never uses DATABASE_URL.
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!TEST_DATABASE_URL) {
  console.info('[skip] Drizzle HeartbeatRepository integration test: TEST_DATABASE_URL is not set');
}

describe.skipIf(!TEST_DATABASE_URL)('createDrizzleHeartbeatRepository (integration)', () => {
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

  test('inserts, then updates the single row with the DB clock', async () => {
    const repository = createDrizzleHeartbeatRepository(handle.db);
    await repository.upsert({ ...RECORD, claudeAuth: null });
    await handle.db
      .update(runnerHeartbeat)
      .set({ lastSeenAt: sql`now() - interval '1 hour'` })
      .where(eq(runnerHeartbeat.id, RUNNER_HEARTBEAT_ID));

    await repository.upsert(RECORD);

    const rows = await handle.db.select().from(runnerHeartbeat);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({ id: RUNNER_HEARTBEAT_ID, pid: 4242, claudeAuth: CLAUDE_AUTH });
    const [{ now } = { now: 0 }] = await handle.db.execute<{ now: number }>(
      sql`select (extract(epoch from now()) * 1000)::float8 as now`,
    );
    expect(Math.abs(now - (row?.lastSeenAt.getTime() ?? 0))).toBeLessThan(10_000);
  });
});
