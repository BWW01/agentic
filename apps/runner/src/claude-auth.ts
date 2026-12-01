import { z } from 'zod';
import type { ClaudeAuthState } from '@agent-studio/db';
import type { CommandResult, CommandRunner } from './exec.ts';
import { buildSubscriptionEnv } from './subscription-env.ts';
import type { EnvSource } from './subscription-env.ts';

/** `--json` is the documented default; it is passed explicitly so a new default cannot break us. */
export const CLAUDE_AUTH_STATUS_ARGV = ['claude', 'auth', 'status', '--json'] as const;

/** ADR 0005: the check is killed after 10 s. */
export const CLAUDE_AUTH_TIMEOUT_MS = 10_000;

/** ADR 0005: the `authMethod` values of a subscription (claude.ai) login. */
export const SUBSCRIPTION_AUTH_METHODS: ReadonlySet<string> = new Set(['claude.ai', 'oauth_token']);

/**
 * The stored `message` of each outcome. Fixed texts only: the CLI output (which contains the
 * e-mail, organization and config paths) and error messages (which may contain paths) are never
 * stored or logged. The api shows its own localized text per status (ADR 0005).
 */
export const CLAUDE_AUTH_MESSAGES = {
  notLoggedIn: 'claude CLI is not logged in',
  unsupportedMethod: 'claude CLI is logged in with an unsupported auth method',
  notFound: 'claude CLI not found',
  spawnFailed: 'claude CLI could not be started',
  timedOut: 'claude auth status timed out',
  invalidOutput: 'claude auth status returned invalid JSON',
  unexpectedExit: 'claude auth status exited with an unexpected code',
} as const;

// The same shape the api accepts for a stored `authMethod` (apps/api/src/health/evaluate.ts).
const AUTH_METHOD_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

// Only the read fields; every other key (email, orgName, configDirectory, ...) is dropped here.
const statusOutputSchema = z.object({
  authMethod: z.string(),
  loginExpiresAt: z.unknown().optional(),
});

const isoDateTime = z.iso.datetime({ offset: true });

export interface CheckClaudeAuthOptions {
  /** The runner environment; `ANTHROPIC_API_KEY` is removed before the CLI is started. */
  env?: EnvSource;
  /** The clock for `checkedAt`. */
  now?: () => Date;
  /** Aborting kills a running check (runner shutdown). */
  signal?: AbortSignal;
}

/** A strict ISO date-time (normalized to UTC `...Z`), or `null` for anything else. */
function normalizeExpiry(value: unknown): string | null {
  if (typeof value !== 'string' || !isoDateTime.safeParse(value).success) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function errorCode(err: unknown): unknown {
  return typeof err === 'object' && err !== null && 'code' in err ? err.code : undefined;
}

/**
 * Runs `claude auth status` (ADR 0005, SPEC 7.5) and maps it to the whitelisted
 * {@link ClaudeAuthState}. Never rejects and never logs: every failure becomes an `error` state.
 * - exit 0 and `authMethod` is `claude.ai` or `oauth_token` -> `ok`;
 * - exit 0 and any other `authMethod` -> `unsupported_method`;
 * - exit 1 -> `not_logged_in`;
 * - missing binary (ENOENT), start failure, timeout, invalid JSON or another exit -> `error`.
 */
export async function checkClaudeAuth(
  exec: CommandRunner,
  options: CheckClaudeAuthOptions = {},
): Promise<ClaudeAuthState> {
  const now = options.now ?? (() => new Date());
  const state = (
    status: ClaudeAuthState['status'],
    message: string | null,
    authMethod: string | null = null,
    loginExpiresAt: string | null = null,
  ): ClaudeAuthState => ({
    status,
    authMethod,
    loginExpiresAt,
    checkedAt: now().toISOString(),
    message,
  });

  let result: CommandResult;
  try {
    result = await exec(CLAUDE_AUTH_STATUS_ARGV, {
      env: buildSubscriptionEnv(options.env ?? process.env),
      timeoutMs: CLAUDE_AUTH_TIMEOUT_MS,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
  } catch (err) {
    return errorCode(err) === 'ENOENT'
      ? state('error', CLAUDE_AUTH_MESSAGES.notFound)
      : state('error', CLAUDE_AUTH_MESSAGES.spawnFailed);
  }

  if (result.timedOut) return state('error', CLAUDE_AUTH_MESSAGES.timedOut);
  if (result.exitCode === 1) return state('not_logged_in', CLAUDE_AUTH_MESSAGES.notLoggedIn);
  if (result.exitCode !== 0) return state('error', CLAUDE_AUTH_MESSAGES.unexpectedExit);

  let parsed: ReturnType<typeof statusOutputSchema.safeParse>;
  try {
    parsed = statusOutputSchema.safeParse(JSON.parse(result.stdout));
  } catch {
    return state('error', CLAUDE_AUTH_MESSAGES.invalidOutput);
  }
  if (!parsed.success) return state('error', CLAUDE_AUTH_MESSAGES.invalidOutput);

  const { authMethod: rawMethod, loginExpiresAt } = parsed.data;
  const authMethod = AUTH_METHOD_PATTERN.test(rawMethod) ? rawMethod : null;
  const expiresAt = normalizeExpiry(loginExpiresAt);
  return SUBSCRIPTION_AUTH_METHODS.has(rawMethod)
    ? state('ok', null, authMethod, expiresAt)
    : state('unsupported_method', CLAUDE_AUTH_MESSAGES.unsupportedMethod, authMethod, expiresAt);
}
