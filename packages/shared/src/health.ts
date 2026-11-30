import { z } from 'zod';
import { CLAUDE_AUTH_STATUSES } from '@agent-studio/db/constants';

// The `/health` response contract (ADR 0005, docs/plan/M0.md "Közös technikai keretek").

/** Overall status: `ok` only if every check is `ok`; `down` if the DB is unreachable. */
export const HEALTH_STATUSES = ['ok', 'degraded', 'down'] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export const DB_CHECK_STATUSES = ['ok', 'error'] as const;
export type DbCheckStatus = (typeof DB_CHECK_STATUSES)[number];

/** `stale`: the last heartbeat is older than the threshold; `missing`: no heartbeat row. */
export const RUNNER_CHECK_STATUSES = ['ok', 'stale', 'missing', 'unknown'] as const;
export type RunnerCheckStatus = (typeof RUNNER_CHECK_STATUSES)[number];

/** The statuses the runner stores (ADR 0005), plus `unknown` when there is no usable data. */
export const CLAUDE_AUTH_CHECK_STATUSES = [...CLAUDE_AUTH_STATUSES, 'unknown'] as const;
export type ClaudeAuthCheckStatus = (typeof CLAUDE_AUTH_CHECK_STATUSES)[number];

const isoDateTime = z.iso.datetime({ offset: true });

export const dbCheckSchema = z.strictObject({
  status: z.enum(DB_CHECK_STATUSES),
  message: z.string().nullable(),
});

export const runnerCheckSchema = z.strictObject({
  status: z.enum(RUNNER_CHECK_STATUSES),
  lastSeenAt: isoDateTime.nullable(),
  ageSeconds: z.number().int().nonnegative().nullable(),
});

export const claudeAuthCheckSchema = z.strictObject({
  status: z.enum(CLAUDE_AUTH_CHECK_STATUSES),
  authMethod: z.string().nullable(),
  loginExpiresAt: z.string().nullable(),
  checkedAt: z.string().nullable(),
  message: z.string().nullable(),
});

export const healthResponseSchema = z.strictObject({
  status: z.enum(HEALTH_STATUSES),
  time: isoDateTime,
  checks: z.strictObject({
    db: dbCheckSchema,
    runner: runnerCheckSchema,
    claudeAuth: claudeAuthCheckSchema,
  }),
});

export type DbCheck = z.infer<typeof dbCheckSchema>;
export type RunnerCheck = z.infer<typeof runnerCheckSchema>;
export type ClaudeAuthCheck = z.infer<typeof claudeAuthCheckSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
