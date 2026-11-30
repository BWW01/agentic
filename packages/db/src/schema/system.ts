import { integer, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';
import type { ClaudeAuthStatus } from '../constants.ts';
import { createdAt, timestamptz } from './columns.ts';

/**
 * ADR 0005: the whitelisted result of `claude auth status`. Only these fields may be stored;
 * e-mail, organization and config paths are deliberately left out.
 */
export interface ClaudeAuthState {
  status: ClaudeAuthStatus;
  authMethod: string | null;
  loginExpiresAt: string | null;
  checkedAt: string;
  message: string | null;
}

/**
 * ADR 0005: runner liveness. MVP has a single row (`id = RUNNER_HEARTBEAT_ID`, upsert).
 * `last_seen_at` is always written with the DB `now()`, never with the runner's clock.
 */
export const runnerHeartbeat = pgTable('runner_heartbeat', {
  id: text('id').primaryKey(),
  pid: integer('pid').notNull(),
  version: text('version').notNull(),
  startedAt: timestamptz('started_at').notNull(),
  lastSeenAt: timestamptz('last_seen_at').notNull().defaultNow(),
  claudeAuth: jsonb('claude_auth').$type<ClaudeAuthState>(),
});

/**
 * ADR 0007: server-side admin sessions. Only the SHA-256 hash of the session token is stored,
 * never the token itself.
 */
export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  tokenHash: text('token_hash').notNull().unique('sessions_token_hash_unique'),
  createdAt: createdAt(),
  expiresAt: timestamptz('expires_at').notNull(),
});
