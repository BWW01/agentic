import { drizzle } from 'drizzle-orm/postgres-js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { Sql } from 'postgres';
import * as schema from './schema/index.ts';

export type Database = PostgresJsDatabase<typeof schema> & { $client: Sql };

export interface CreateDbOptions {
  /** Maximum number of pooled connections (postgres.js `max`, default 10). */
  max?: number;
}

export interface DbHandle {
  db: Database;
  /**
   * Closes the pool: waits up to `timeoutSeconds` (default 5) for running queries, then
   * terminates the remaining connections. Safe to call when no connection was ever opened.
   */
  close: (timeoutSeconds?: number) => Promise<void>;
}

const POSTGRES_URL = /^postgres(ql)?:\/\//;

/**
 * Creates a Drizzle instance on a postgres.js pool. postgres.js opens connections lazily on the
 * first query, so neither importing this module nor calling `createDb` touches the network.
 *
 * The URL is validated up front: an empty value would make postgres.js silently fall back to
 * the `PG*` environment variables. The error message never contains the URL (it may hold a
 * password).
 */
export function createDb(url: string, options: CreateDbOptions = {}): DbHandle {
  if (!POSTGRES_URL.test(url)) {
    throw new Error('Invalid database URL: expected a postgres:// or postgresql:// URL');
  }
  const client = postgres(url, { max: options.max ?? 10 });
  const db = drizzle({ client, schema });
  return {
    db,
    close: (timeoutSeconds = 5) => client.end({ timeout: timeoutSeconds }),
  };
}
