import { createLogger } from '@agent-studio/shared';
import type { Logger } from '@agent-studio/shared';
import type { HeartbeatSnapshot } from '../src/health/evaluate.ts';
import type { HealthRepository } from '../src/health/repository.ts';

/** A logger writing JSON lines into memory (pino writes synchronously to a `write` stream). */
export function memoryLogger(): {
  logger: Logger;
  lines: string[];
  records: () => Record<string, unknown>[];
} {
  const lines: string[] = [];
  const logger = createLogger('api-test', {
    level: 'debug',
    destination: { write: (line: string) => void lines.push(line) },
  });
  return {
    logger,
    lines,
    records: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

/** An in-memory {@link HealthRepository}; `fail` makes every call reject like a dead DB. */
export function fakeHealthRepository(state: {
  dbNow?: Date;
  heartbeat?: HeartbeatSnapshot | null;
  fail?: Error;
  hang?: boolean;
}): HealthRepository {
  const answer = <T>(value: T): Promise<T> => {
    if (state.hang) return new Promise<T>(() => {});
    return state.fail ? Promise.reject(state.fail) : Promise.resolve(value);
  };
  return {
    dbNow: () => answer(state.dbNow ?? new Date('2026-11-30T12:00:00.000Z')),
    heartbeat: () => answer(state.heartbeat ?? null),
  };
}
