import { eq, sql } from 'drizzle-orm';
import { RUNNER_HEARTBEAT_ID, runnerHeartbeat } from '@agent-studio/db';
import type { Database } from '@agent-studio/db';
import type { HeartbeatSnapshot } from './evaluate.ts';

/** Read access for `/health` (ADR 0005). Every method rejects when the DB is unreachable. */
export interface HealthRepository {
  /** Runs `select 1` and returns the database's `now()`. */
  dbNow(): Promise<Date>;
  /** The single runner heartbeat row, or `null` if the runner has never written one. */
  heartbeat(): Promise<HeartbeatSnapshot | null>;
}

interface PingRow extends Record<string, unknown> {
  ok: number;
  now_ms: number;
}

export function createDrizzleHealthRepository(db: Database): HealthRepository {
  return {
    async dbNow() {
      // drizzle's postgres-js driver returns timestamptz values of raw queries as text, so
      // `now()` is read as epoch milliseconds (float8, parsed as a number by postgres.js).
      const rows = await db.execute<PingRow>(
        sql`select 1 as ok, (extract(epoch from now()) * 1000)::float8 as now_ms`,
      );
      const row = rows[0];
      if (row === undefined || row.ok !== 1 || !Number.isFinite(row.now_ms)) {
        throw new Error('health ping returned an unexpected result');
      }
      return new Date(row.now_ms);
    },

    async heartbeat() {
      const rows = await db
        .select({ lastSeenAt: runnerHeartbeat.lastSeenAt, claudeAuth: runnerHeartbeat.claudeAuth })
        .from(runnerHeartbeat)
        .where(eq(runnerHeartbeat.id, RUNNER_HEARTBEAT_ID))
        .limit(1);
      return rows[0] ?? null;
    },
  };
}
