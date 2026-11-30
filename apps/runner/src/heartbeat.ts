import type { ClaudeAuthState } from '@agent-studio/db';
import type { Logger } from '@agent-studio/shared';
import type { HeartbeatRecord, HeartbeatRepository } from './repository.ts';

/** ADR 0005: a heartbeat every 5 s (the api treats 15 s as stale). */
export const HEARTBEAT_INTERVAL_MS = 5_000;
/** ADR 0005: `claude auth status` at start and then every 60 s. */
export const CLAUDE_AUTH_INTERVAL_MS = 60_000;

/** Repeating timers, injectable for tests. `every` returns a function that cancels the timer. */
export interface Timers {
  every(intervalMs: number, callback: () => void): () => void;
}

export const realTimers: Timers = {
  every(intervalMs, callback) {
    const handle = setInterval(callback, intervalMs);
    return () => clearInterval(handle);
  },
};

export interface HeartbeatLoopDeps {
  repository: HeartbeatRepository;
  /** Runs one CLI check; must not reject (see `checkClaudeAuth`). */
  checkAuth: (signal: AbortSignal) => Promise<ClaudeAuthState>;
  logger: Logger;
  identity: Omit<HeartbeatRecord, 'claudeAuth'>;
  timers?: Timers;
  heartbeatIntervalMs?: number;
  authIntervalMs?: number;
}

export interface HeartbeatLoop {
  /** Stops both timers and kills a running CLI check. Pending DB writes are not awaited. */
  stop(): void;
  /** Resolves when no DB write and no CLI check is running (for tests). */
  idle(): Promise<void>;
}

/**
 * Drizzle wraps driver errors in a `DrizzleQueryError` whose message and fields repeat the whole
 * query and its parameters; the wrapped driver error (e.g. `ECONNREFUSED`) is what matters.
 */
function driverError(err: unknown): unknown {
  return err instanceof Error && err.cause instanceof Error ? err.cause : err;
}

/**
 * Starts the runner heartbeat (ADR 0005): an upsert into `runner_heartbeat` at once and every
 * `heartbeatIntervalMs`, and a `claude auth status` check at once and every `authIntervalMs`.
 * - A failed write is logged and retried on the next tick; the loop never exits on DB errors.
 * - Writes never overlap: a tick during a slow write schedules one more write after it, so a
 *   hanging DB does not pile up queries, and the last write always carries the latest state.
 * - Checks never overlap either; a finished check is written at once (not on the next tick).
 */
export function startHeartbeatLoop(deps: HeartbeatLoopDeps): HeartbeatLoop {
  const { repository, checkAuth, logger, identity } = deps;
  const timers = deps.timers ?? realTimers;
  const abort = new AbortController();
  let stopped = false;
  let claudeAuth: ClaudeAuthState | null = null;
  let writing: Promise<void> | null = null;
  let writeAgain = false;
  let writeFailing = false;
  let checking: Promise<void> | null = null;

  async function writeOnce(): Promise<void> {
    try {
      await repository.upsert({ ...identity, claudeAuth });
      if (writeFailing) logger.info('heartbeat write recovered');
      writeFailing = false;
    } catch (err) {
      if (stopped) return;
      writeFailing = true;
      logger.warn({ err: driverError(err) }, 'heartbeat write failed, retrying on the next tick');
    }
  }

  async function drainWrites(): Promise<void> {
    do {
      writeAgain = false;
      await writeOnce();
    } while (writeAgain && !stopped);
    // Same synchronous step as the loop condition, so no requested write can be lost.
    writing = null;
  }

  function write(): void {
    if (stopped) return;
    if (writing !== null) {
      writeAgain = true;
      return;
    }
    writing = drainWrites();
  }

  async function runCheck(): Promise<void> {
    try {
      const state = await checkAuth(abort.signal);
      if (stopped) return;
      if (state.status !== claudeAuth?.status) {
        // Whitelisted fields only; the raw CLI output never reaches this point.
        logger.info(
          { status: state.status, authMethod: state.authMethod, reason: state.message },
          'claude auth status changed',
        );
      }
      claudeAuth = state;
      write();
    } catch {
      // `checkClaudeAuth` does not reject; the error is not logged because it could carry output.
      if (!stopped) logger.error('claude auth check failed unexpectedly');
    } finally {
      checking = null;
    }
  }

  function check(): void {
    if (stopped || checking !== null) return;
    checking = runCheck();
  }

  write();
  check();
  const cancelHeartbeat = timers.every(deps.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS, write);
  const cancelCheck = timers.every(deps.authIntervalMs ?? CLAUDE_AUTH_INTERVAL_MS, check);

  return {
    stop() {
      if (stopped) return;
      stopped = true;
      cancelHeartbeat();
      cancelCheck();
      abort.abort();
    },
    async idle() {
      while (writing !== null || checking !== null) {
        await Promise.all([writing, checking]);
      }
    },
  };
}
