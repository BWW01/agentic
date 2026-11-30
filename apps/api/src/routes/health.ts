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

/** `GET /health` (SPEC 6., ADR 0005): unauthenticated, returns status codes only. */
export function createHealthHandler(deps: HealthRouteDeps): Handler {
  return async (c) => {
    let input: HealthInput;
    try {
      const [dbNow, heartbeat] = await withTimeout(
        Promise.all([deps.repository.dbNow(), deps.repository.heartbeat()]),
        deps.timeoutMs,
      );
      input = { dbOk: true, dbNow, heartbeat, now: deps.clock() };
    } catch (err) {
      deps.logger.warn({ err }, 'health: database check failed');
      input = { dbOk: false, now: deps.clock() };
    }
    const { httpStatus, body } = evaluateHealth(input);
    return c.json(body, httpStatus);
  };
}
