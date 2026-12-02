import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb, INVALID_URL_MESSAGE } from './client.ts';
import type { Database } from './client.ts';

/** The drizzle-kit output folder (`drizzle.config.ts` `out`), resolved independently of cwd. */
export const MIGRATIONS_FOLDER = join(import.meta.dir, '..', 'migrations');

/**
 * Applies every pending migration with the programmatic migrator (ADR 0008). Idempotent: the
 * applied migrations are tracked in `drizzle.__drizzle_migrations`, so a second run is a no-op.
 */
export async function applyMigrations(db: Database): Promise<void> {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
}

/** Swallows server notices (e.g. "schema drizzle already exists, skipping"). */
export const ignoreNotice = (): void => {};

/**
 * Session-level advisory lock key held while migrating (an arbitrary constant, unique to this
 * app). The api container migrates at startup and `bun run db:migrate` may run on the host at
 * the same time; the drizzle migrator itself takes no lock, so two runs could both apply a
 * pending migration.
 */
export const MIGRATION_LOCK_KEY = 72_093_001;

/**
 * `applyMigrations` on a short-lived single-connection pool, serialized with
 * `pg_advisory_lock`. With `max: 1` every query (lock, migration transaction, unlock) runs on
 * the same connection, so the session lock covers the whole run; closing the connection
 * releases it even if the unlock is never reached.
 */
export async function runMigrations(url: string): Promise<void> {
  const handle = createDb(url, { max: 1, onNotice: ignoreNotice });
  try {
    await handle.db.execute(sql`select pg_advisory_lock(${MIGRATION_LOCK_KEY}::bigint)`);
    await applyMigrations(handle.db);
    await handle.db.execute(sql`select pg_advisory_unlock(${MIGRATION_LOCK_KEY}::bigint)`);
  } finally {
    await handle.close();
  }
}

/**
 * Fixed descriptions of the failures a developer can fix (Postgres SQLSTATE codes and the
 * socket error codes postgres.js passes on). Never the server text: it can quote the user or
 * database name, and a Drizzle `Failed query` message quotes the SQL and its parameters.
 */
const MIGRATION_ERROR_DESCRIPTIONS: Readonly<Record<string, string>> = {
  '28P01': 'authentication failed: check the password in DATABASE_URL against POSTGRES_PASSWORD',
  '28000': 'authorization rejected (unknown role or pg_hba rule)',
  '3D000': 'the database does not exist',
  '42501': 'insufficient privilege',
  '53300': 'too many connections',
  '57P03': 'the database server is starting up, try again',
  ECONNREFUSED: 'connection refused: is the database running (docker compose up -d db)?',
  ENOTFOUND: 'the database host name does not resolve',
  EAI_AGAIN: 'the database host name does not resolve',
  ETIMEDOUT: 'connection timed out',
  CONNECT_TIMEOUT: 'connection timed out',
  CONNECTION_CLOSED: 'the server closed the connection',
  CONNECTION_ENDED: 'the server closed the connection',
};

// A Postgres SQLSTATE (5 characters) or a Node/postgres.js error code (`ECONNREFUSED`).
const SAFE_CODE = /^(?:[0-9A-Z]{5}|[A-Z][A-Z0-9_]{1,39})$/;

/** The first error `code` in the cause chain that looks like a SQLSTATE or socket code. */
function errorCodeOf(err: unknown): string | null {
  let current = err;
  for (let depth = 0; depth < 8 && typeof current === 'object' && current !== null; depth += 1) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string' && SAFE_CODE.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

/**
 * One line describing why `db:migrate` failed, built only from fixed strings and a validated
 * error code: e.g. `authentication failed: … (28P01)`. Never the URL, the password, the server's
 * message or the failed SQL (Drizzle wraps the Postgres error in a `Failed query: …` error).
 */
export function describeMigrationError(err: unknown): string {
  if (err instanceof Error && err.message === INVALID_URL_MESSAGE) return INVALID_URL_MESSAGE;
  const code = errorCodeOf(err);
  if (code === null) return 'unexpected error (no error code)';
  return `${MIGRATION_ERROR_DESCRIPTIONS[code] ?? 'database error'} (${code})`;
}

// `bun run db:migrate` (root): Bun loads the root `.env`, so `DATABASE_URL` comes from there.
if (import.meta.main) {
  const url = process.env.DATABASE_URL;
  if (!url) {
    process.stderr.write('db:migrate: DATABASE_URL is not set\n');
    process.exit(1);
  }
  try {
    await runMigrations(url);
    process.stdout.write('db:migrate: migrations are up to date\n');
  } catch (err) {
    process.stderr.write(`db:migrate failed: ${describeMigrationError(err)}\n`);
    process.exit(1);
  }
}
