import { bigserial, index, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import { createdAt, timestamptz } from './columns.ts';
import { jobStatusEnum } from './enums.ts';

/**
 * SPEC 4.1 Job: the Postgres-backed queue. `type` is `text` per the SPEC; the allowed values are
 * listed in `JOB_TYPES` and validated by the application.
 */
export const jobs = pgTable(
  'jobs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    type: text('type').notNull(),
    payload: jsonb('payload').notNull(),
    status: jobStatusEnum('status').notNull().default('pending'),
    lockedAt: timestamptz('locked_at'),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    createdAt: createdAt(),
  },
  (t) => [index('jobs_status_idx').on(t.status)],
);
