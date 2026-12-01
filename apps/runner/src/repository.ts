import { sql } from 'drizzle-orm';
import { RUNNER_HEARTBEAT_ID, runnerHeartbeat } from '@agent-studio/db';
import type { ClaudeAuthState, Database } from '@agent-studio/db';

/** One heartbeat write (ADR 0005). `last_seen_at` is not part of it: the DB sets it. */
export interface HeartbeatRecord {
  pid: number;
  version: string;
  startedAt: Date;
  /** The latest `claude auth status` result, or `null` before the first check finished. */
  claudeAuth: ClaudeAuthState | null;
}

/** Write access to the `runner_heartbeat` row. Rejects when the DB is unreachable. */
export interface HeartbeatRepository {
  upsert(record: HeartbeatRecord): Promise<void>;
}

/**
 * The upsert of the single heartbeat row (`id = RUNNER_HEARTBEAT_ID`). `last_seen_at` is always
 * the database's `now()`, never the runner clock (ADR 0005).
 */
export function heartbeatUpsertQuery(db: Database, record: HeartbeatRecord) {
  const values = {
    pid: record.pid,
    version: record.version,
    startedAt: record.startedAt,
    lastSeenAt: sql`now()`,
    claudeAuth: record.claudeAuth,
  };
  return db
    .insert(runnerHeartbeat)
    .values({ id: RUNNER_HEARTBEAT_ID, ...values })
    .onConflictDoUpdate({ target: runnerHeartbeat.id, set: values });
}

export function createDrizzleHeartbeatRepository(db: Database): HeartbeatRepository {
  return {
    async upsert(record) {
      await heartbeatUpsertQuery(db, record);
    },
  };
}
