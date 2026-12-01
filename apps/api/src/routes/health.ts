import type { Handler } from 'hono';
import type { Logger } from '@agent-studio/shared';
import { evaluateHealth } from '../health/evaluate.ts';
import type { HealthInput } from '../health/evaluate.ts';
import type { HealthRepository } from '../health/repository.ts';

export interface HealthRouteDeps {
  repository: HealthRepository;
  logger: Logger;
  clock: () => Date;
  /** A DB that does not answer within this time counts as unreachable. */
  timeoutMs: number;
}

/** Rejects after `ms`; the timer is always cleared so it never keeps the process alive. */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * `GET /health` (SPEC 6., ADR 0005): unauthenticated, returns status codes only.
 *
 * Hardened against request floods (M0-T4 security finding 6): concurrent requests share one
 * in-flight DB check (single flight), so a flood never queues more than one check, and a failing
 * DB is logged at `warn` only when it goes from reachable to unreachable (`debug` afterwards).
 * The queries themselves are bounded by the health pool's `statement_timeout` (see `index.ts`).
 */
export function createHealthHandler(deps: HealthRouteDeps): Handler {
  let inFlight: Promise<HealthInput> | null = null;
  let lastDbOk: boolean | null = null;

  const check = async (): Promise<HealthInput> => {
    try {
      const [dbNow, heartbeat] = await withTimeout(
        Promise.all([deps.repository.dbNow(), deps.repository.heartbeat()]),
        deps.timeoutMs,
      );
      lastDbOk = true;
      return { dbOk: true, dbNow, heartbeat, now: deps.clock() };
    } catch (err) {
      if (lastDbOk === false) deps.logger.debug({ err }, 'health: database check failed');
      else deps.logger.warn({ err }, 'health: database check failed');
      lastDbOk = false;
      return { dbOk: false, now: deps.clock() };
    }
  };

  return async (c) => {
    inFlight ??= check().finally(() => {
      inFlight = null;
    });
    const { httpStatus, body } = evaluateHealth(await inFlight);
    return c.json(body, httpStatus);
  };
}
