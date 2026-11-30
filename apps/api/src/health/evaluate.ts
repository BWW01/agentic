import { z } from 'zod';
import { CLAUDE_AUTH_STATUSES } from '@agent-studio/db/constants';
import type {
  ClaudeAuthCheck,
  ClaudeAuthCheckStatus,
  HealthResponse,
  RunnerCheck,
} from '@agent-studio/shared';

/** ADR 0005: a heartbeat older than this is `stale` (the runner writes one every 5 s). */
export const RUNNER_STALE_AFTER_MS = 15_000;

/** The runner heartbeat row as read from the DB (ADR 0005). */
export interface HeartbeatSnapshot {
  lastSeenAt: Date;
  /** The raw `claude_auth` jsonb; its shape is not enforced by the DB, so it is validated here. */
  claudeAuth: unknown;
}

export type HealthInput =
  | {
      dbOk: true;
      /** The database's `now()`, so the heartbeat age does not depend on the api clock. */
      dbNow: Date;
      heartbeat: HeartbeatSnapshot | null;
      /** The api clock, used for the response `time`. */
      now: Date;
    }
  | { dbOk: false; now: Date };

export interface HealthResult {
  httpStatus: 200 | 503;
  body: HealthResponse;
}

export const DB_ERROR_MESSAGE = 'Az adatbázis nem érhető el';

/** SPEC 7.5: the exact text for a missing or expired `claude` login. */
export const NOT_LOGGED_IN_MESSAGE =
  'Futtasd a `claude` parancsot a runner gépén, és jelentkezz be';

/**
 * The user-facing text per status. The message stored by the runner is deliberately not passed
 * through: the api only returns fixed texts (no paths, e-mails or CLI output).
 */
export const CLAUDE_AUTH_MESSAGES: Readonly<Record<ClaudeAuthCheckStatus, string | null>> = {
  ok: null,
  not_logged_in: NOT_LOGGED_IN_MESSAGE,
  unsupported_method:
    'A `claude` CLI nem előfizetéses (claude.ai) fiókkal van bejelentkezve a runner gépén. Jelentkezz be a `claude` paranccsal a claude.ai fiókoddal',
  error: 'Nem sikerült lekérdezni a `claude` CLI bejelentkezési állapotát a runner gépén',
  unknown: 'A `claude` CLI bejelentkezési állapota nem ismert',
};

// Whitelist of the stored fields (ADR 0005). Unknown keys (e.g. an e-mail) are stripped, and a
// value with an unexpected shape makes the whole check `unknown` instead of being echoed.
const shortText = z.string().max(64);
const storedClaudeAuthSchema = z.object({
  status: z.enum(CLAUDE_AUTH_STATUSES),
  authMethod: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,64}$/)
    .nullable(),
  loginExpiresAt: shortText.nullable(),
  checkedAt: z.iso.datetime({ offset: true }),
});

function claudeAuthCheck(stored: unknown): ClaudeAuthCheck {
  const parsed = storedClaudeAuthSchema.safeParse(stored);
  if (!parsed.success) return unknownClaudeAuth();
  const { status, authMethod, loginExpiresAt, checkedAt } = parsed.data;
  return { status, authMethod, loginExpiresAt, checkedAt, message: CLAUDE_AUTH_MESSAGES[status] };
}

function unknownClaudeAuth(): ClaudeAuthCheck {
  return {
    status: 'unknown',
    authMethod: null,
    loginExpiresAt: null,
    checkedAt: null,
    message: CLAUDE_AUTH_MESSAGES.unknown,
  };
}

function runnerCheck(heartbeat: HeartbeatSnapshot | null, dbNow: Date): RunnerCheck {
  if (heartbeat === null) return { status: 'missing', lastSeenAt: null, ageSeconds: null };
  const ageMs = Math.max(0, dbNow.getTime() - heartbeat.lastSeenAt.getTime());
  return {
    status: ageMs > RUNNER_STALE_AFTER_MS ? 'stale' : 'ok',
    lastSeenAt: heartbeat.lastSeenAt.toISOString(),
    ageSeconds: Math.floor(ageMs / 1000),
  };
}

/**
 * Builds the `/health` response (ADR 0005). Pure: every input, including both clocks, is a
 * parameter.
 * - DB unreachable: `down`, HTTP 503, the runner and `claude` checks are `unknown`.
 * - Otherwise HTTP 200; the overall status is `ok` only if all three checks are `ok`, else
 *   `degraded`.
 * - The `claude` state is the last one the runner stored, also when the heartbeat is stale.
 */
export function evaluateHealth(input: HealthInput): HealthResult {
  const time = input.now.toISOString();
  if (!input.dbOk) {
    return {
      httpStatus: 503,
      body: {
        status: 'down',
        time,
        checks: {
          db: { status: 'error', message: DB_ERROR_MESSAGE },
          runner: { status: 'unknown', lastSeenAt: null, ageSeconds: null },
          claudeAuth: unknownClaudeAuth(),
        },
      },
    };
  }
  const runner = runnerCheck(input.heartbeat, input.dbNow);
  const claudeAuth =
    input.heartbeat === null ? unknownClaudeAuth() : claudeAuthCheck(input.heartbeat.claudeAuth);
  const allOk = runner.status === 'ok' && claudeAuth.status === 'ok';
  return {
    httpStatus: 200,
    body: {
      status: allOk ? 'ok' : 'degraded',
      time,
      checks: { db: { status: 'ok', message: null }, runner, claudeAuth },
    },
  };
}
