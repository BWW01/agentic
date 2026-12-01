import { createLogger } from '@agent-studio/shared';
import type { Logger } from '@agent-studio/shared';
import type { Timers } from '../src/heartbeat.ts';

/** A logger writing JSON lines into memory (pino writes synchronously to a `write` stream). */
export function memoryLogger(): {
  logger: Logger;
  lines: string[];
  records: () => Record<string, unknown>[];
} {
  const lines: string[] = [];
  const logger = createLogger('runner-test', {
    level: 'debug',
    destination: { write: (line: string) => void lines.push(line) },
  });
  return {
    logger,
    lines,
    records: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

/** Manually driven {@link Timers}: `tick(ms)` fires the callbacks of that interval. */
export function fakeTimers(): Timers & {
  tick: (intervalMs: number) => void;
  active: () => number[];
} {
  const timers = new Map<number, { intervalMs: number; callback: () => void }>();
  let nextId = 0;
  return {
    every(intervalMs, callback) {
      const id = nextId++;
      timers.set(id, { intervalMs, callback });
      return () => void timers.delete(id);
    },
    tick(intervalMs) {
      for (const timer of [...timers.values()]) {
        if (timer.intervalMs === intervalMs) timer.callback();
      }
    },
    active: () => [...timers.values()].map((timer) => timer.intervalMs).sort((a, b) => a - b),
  };
}

/** A promise with its resolve/reject exposed. */
export function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
