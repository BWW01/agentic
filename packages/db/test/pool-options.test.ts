import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { createDb } from '../src/client.ts';
import { MIGRATION_LOCK_KEY, runMigrations } from '../src/migrate.ts';
import { assertSafeTestDatabaseUrl, createTestDb, hasTestDb } from '../src/testing.ts';
import type { TestDb } from '../src/testing.ts';

// ADR 0006: needs TEST_DATABASE_URL (`bun run test:db`); skipped otherwise.
describe.skipIf(!hasTestDb())('statement timeout and the migration lock (integration)', () => {
  let testDb: TestDb;
  let url: string;

  beforeAll(async () => {
    testDb = await createTestDb(); // refuses anything but a separate *_test database
    url = assertSafeTestDatabaseUrl();
  });

  afterAll(async () => {
    await testDb.close();
  });

  test('statementTimeoutMs cancels a slow query on the server (57014)', async () => {
    const handle = createDb(url, { max: 1, statementTimeoutMs: 200, connectTimeoutSeconds: 3 });
    try {
      const [row] = await handle.db.execute<{ statement_timeout: string }>(
        sql`show statement_timeout`,
      );
      expect(row?.statement_timeout).toBe('200ms');
      const err: unknown = await handle.db.execute(sql`select pg_sleep(2)`).then(
        () => null,
        (error: unknown) => error,
      );
      // drizzle wraps the driver error (`cause`); postgres.js puts the SQLSTATE on `code`.
      const { code, cause } = (err ?? {}) as { code?: string; cause?: { code?: string } };
      expect(code ?? cause?.code).toBe('57014');
    } finally {
      await handle.close();
    }
  });

  test('runMigrations waits for the advisory lock held by another session', async () => {
    const other = createDb(url, { max: 1 });
    try {
      await other.db.execute(sql`select pg_advisory_lock(${MIGRATION_LOCK_KEY}::bigint)`);
      let done = false;
      const run = runMigrations(url).then(() => {
        done = true;
      });
      await Bun.sleep(300);
      expect(done).toBe(false);
      await other.db.execute(sql`select pg_advisory_unlock(${MIGRATION_LOCK_KEY}::bigint)`);
      await run;
      expect(done).toBe(true);
    } finally {
      await other.close();
    }
  });
});
