import { drizzle } from 'drizzle-orm/postgres-js';
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { Sql } from 'postgres';
import * as schema from './schema/index.ts';

export type Database = PostgresJsDatabase<typeof schema> & { $client: Sql };

export interface CreateDbOptions {
  /** Maximum number of pooled connections (postgres.js `max`, default 10). */
  max?: number;
  /**
   * Server NOTICE handler (postgres.js `onnotice`, default: `console.log`). The migrator passes a
   * no-op, because `CREATE ... IF NOT EXISTS` emits a notice on every run.
   */
  onNotice?: (notice: postgres.Notice) => void;
  /** Connection attempt timeout in seconds (postgres.js `connect_timeout`, default 30). */
  connectTimeoutSeconds?: number;
  /**
   * Server-side `statement_timeout` in milliseconds for every connection of the pool (sent as a
   * startup parameter, postgres.js `connection`). Default: the server's (no limit).
   */
  statementTimeoutMs?: number;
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
// Whitespace and control characters: the WHATWG URL parser silently strips or removes them,
// so they would otherwise slip through validation (e.g. a trailing newline from a .env file).
// eslint-disable-next-line no-control-regex -- matching control characters is the point here
const WHITESPACE_OR_CONTROL = /[\s\u0000-\u001f\u007f]/;

export const INVALID_URL_MESSAGE =
  'Invalid database URL: expected postgres://[user[:password]@]host[:port]/database';

/**
 * Validates a postgres.js connection URL up front, so that every rejection produces our own
 * message (never the URL or its password; the parser's error is deliberately not attached as
 * `cause`, because it may quote the input). Rejected:
 * - non-strings, other schemes, whitespace or control characters;
 * - anything the WHATWG URL parser rejects (e.g. a non-numeric port, a broken IPv6 host);
 * - an empty host, which would make postgres.js fall back to the `PG*` env vars / localhost;
 * - invalid percent-encoding in the user, password or database path. postgres.js decodes the
 *   user and password, but takes the database name from the path as is (no percent-decoding),
 *   so `agent%5Fstudio` names a database literally called `agent%5Fstudio`.
 */
export function assertDatabaseUrl(url: unknown): asserts url is string {
  if (typeof url !== 'string' || !POSTGRES_URL.test(url) || WHITESPACE_OR_CONTROL.test(url)) {
    throw new Error(INVALID_URL_MESSAGE);
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
    decodeURIComponent(parsed.username);
    decodeURIComponent(parsed.password);
    decodeURIComponent(parsed.pathname);
  } catch {
    throw new Error(INVALID_URL_MESSAGE);
  }
  if (parsed.hostname === '') {
    throw new Error(INVALID_URL_MESSAGE);
  }
}

/**
 * Creates a Drizzle instance on a postgres.js pool. postgres.js opens connections lazily on the
 * first query, so neither importing this module nor calling `createDb` touches the network.
 * The URL is validated first (see `assertDatabaseUrl`).
 */
export function createDb(url: string, options: CreateDbOptions = {}): DbHandle {
  assertDatabaseUrl(url);
  const client = postgres(url, {
    max: options.max ?? 10,
    ...(options.onNotice ? { onnotice: options.onNotice } : {}),
    ...(options.connectTimeoutSeconds === undefined
      ? {}
      : { connect_timeout: options.connectTimeoutSeconds }),
    ...(options.statementTimeoutMs === undefined
      ? {}
      : { connection: { statement_timeout: options.statementTimeoutMs } }),
  });
  const db = drizzle({ client, schema });
  return {
    db,
    close: (timeoutSeconds = 5) => client.end({ timeout: timeoutSeconds }),
  };
}
