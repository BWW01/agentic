/**
 * Test-database helper (ADR 0006). DB integration tests use `TEST_DATABASE_URL` only, never
 * `DATABASE_URL`, and this module refuses to touch anything that does not look like a dedicated
 * test database, because `createTestDb` truncates every table.
 */
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { is, sql } from 'drizzle-orm';
import { assertDatabaseUrl, createDb } from './client.ts';
import type { DbHandle } from './client.ts';
import { applyMigrations, ignoreNotice } from './migrate.ts';
import * as schema from './schema/index.ts';

export const TEST_DATABASE_SUFFIX = '_test';

type Env = Readonly<Record<string, string | undefined>>;

/** True when `TEST_DATABASE_URL` is set (use with `describe.skipIf(!hasTestDb())`). */
export function hasTestDb(env: Env = process.env): boolean {
  return Boolean(env.TEST_DATABASE_URL);
}

/**
 * Query parameters that would replace the database or role taken from the URL: postgres.js
 * sends every unknown query parameter as a startup parameter, which overrides the path
 * (`…/x_test?database=agent_studio` connects to `agent_studio`). Compared case-insensitively.
 */
export const FORBIDDEN_TEST_URL_PARAMS: readonly string[] = ['database', 'db', 'user', 'options'];

interface DbTarget {
  host: string;
  port: string;
  database: string;
  params: string[];
}

function targetOf(url: string): DbTarget {
  assertDatabaseUrl(url);
  const parsed = new URL(url);
  return {
    host: parsed.hostname.toLowerCase(),
    port: parsed.port || '5432',
    // Decoded, although postgres.js uses the path as is: the stricter reading of the two (an
    // encoded name either still ends in `_test` or names a database that does not exist).
    database: decodeURIComponent(parsed.pathname.replace(/^\//, '')),
    params: [...parsed.searchParams.keys()].map((key) => key.toLowerCase()),
  };
}

/**
 * Returns the test URL if it is safe to migrate and truncate, otherwise throws. Refused:
 * - a missing or malformed `TEST_DATABASE_URL`;
 * - a database name not ending in `_test`;
 * - a {@link FORBIDDEN_TEST_URL_PARAMS} query parameter (it could name another database);
 * - the same database as `DATABASE_URL` (same string, or same host, port and database name);
 * - a `DATABASE_URL` whose database name also ends in `_test`: the same-database check compares
 *   host strings, so `localhost` and `127.0.0.1` would pass as different servers, and then even
 *   the server-side `current_database()` check could not tell the two databases apart.
 * Error messages are fixed strings and never contain either URL.
 */
export function assertSafeTestDatabaseUrl(env: Env = process.env): string {
  const url = env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL is not set');
  let test: DbTarget;
  try {
    test = targetOf(url);
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid postgres:// URL');
  }
  if (!test.database.endsWith(TEST_DATABASE_SUFFIX)) {
    throw new Error(`TEST_DATABASE_URL must name a database ending in "${TEST_DATABASE_SUFFIX}"`);
  }
  if (test.params.some((param) => FORBIDDEN_TEST_URL_PARAMS.includes(param))) {
    throw new Error(
      `TEST_DATABASE_URL must not set the query parameters ${FORBIDDEN_TEST_URL_PARAMS.join(', ')}`,
    );
  }
  const devUrl = env.DATABASE_URL;
  if (devUrl) {
    if (devUrl === url) throw new Error('TEST_DATABASE_URL must differ from DATABASE_URL');
    let dev: DbTarget | null = null;
    try {
      dev = targetOf(devUrl);
    } catch {
      // A malformed DATABASE_URL cannot point to the test database; the string check above
      // already covered the identical case.
    }
    if (
      dev !== null &&
      dev.host === test.host &&
      dev.port === test.port &&
      dev.database === test.database
    ) {
      throw new Error('TEST_DATABASE_URL must differ from DATABASE_URL');
    }
    if (dev?.database.endsWith(TEST_DATABASE_SUFFIX)) {
      throw new Error(`DATABASE_URL must not name a database ending in "${TEST_DATABASE_SUFFIX}"`);
    }
  }
  return url;
}

/** The names of every table in the Drizzle schema (the migrator's own table is not included). */
export const SCHEMA_TABLE_NAMES: readonly string[] = (Object.values(schema) as unknown[])
  .filter((value): value is PgTable => is(value, PgTable))
  .map((table) => getTableConfig(table).name)
  .sort();

export interface TestDb extends DbHandle {
  /** Empties every schema table (`TRUNCATE ... RESTART IDENTITY CASCADE`). */
  truncate: () => Promise<void>;
}

/**
 * Validates `TEST_DATABASE_URL` (see `assertSafeTestDatabaseUrl`) before any connection is
 * opened, checks `current_database()` on the server (so a URL that somehow resolves to another
 * database is still refused), applies the migrations, and returns a handle with an emptied
 * database. `truncate` repeats the server-side check every time.
 */
export async function createTestDb(env: Env = process.env): Promise<TestDb> {
  const url = assertSafeTestDatabaseUrl(env);
  const handle = createDb(url, { max: 2, onNotice: ignoreNotice });
  const assertTestDatabase = async (): Promise<void> => {
    const [row] = await handle.db.execute<{ name: string }>(sql`select current_database() as name`);
    if (!row?.name.endsWith(TEST_DATABASE_SUFFIX)) {
      throw new Error('refusing to continue: the connected database is not a test database');
    }
  };
  const truncate = async (): Promise<void> => {
    await assertTestDatabase();
    const tables = sql.join(
      SCHEMA_TABLE_NAMES.map((name) => sql.identifier(name)),
      sql`, `,
    );
    await handle.db.execute(sql`truncate table ${tables} restart identity cascade`);
  };
  try {
    await assertTestDatabase();
    await applyMigrations(handle.db);
    await truncate();
  } catch (err) {
    await handle.close();
    throw err;
  }
  return { ...handle, truncate };
}
