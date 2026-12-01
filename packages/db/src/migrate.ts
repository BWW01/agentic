import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from './client.ts';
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
    // Never the URL: `createDb` rejects with a fixed message, and postgres.js errors carry no
    // password. Only the error name, code and message are printed.
    const code =
      typeof err === 'object' && err !== null && 'code' in err ? ` [${String(err.code)}]` : '';
    const message = err instanceof Error ? `${err.name}${code}: ${err.message}` : 'unknown error';
    process.stderr.write(`db:migrate failed: ${message}\n`);
    process.exit(1);
  }
}
