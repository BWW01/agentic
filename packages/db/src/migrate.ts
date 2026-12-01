import { join } from 'node:path';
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

/** `applyMigrations` on a short-lived single-connection pool. */
export async function runMigrations(url: string): Promise<void> {
  const handle = createDb(url, { max: 1, onNotice: ignoreNotice });
  try {
    await applyMigrations(handle.db);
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
