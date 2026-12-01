import type { Logger } from '@agent-studio/shared';
import { loggableError } from './middleware/error.ts';

export type FatalEvent = 'uncaughtException' | 'unhandledRejection';

/** The part of `process` the fatal handlers use (injectable in tests). */
export interface FatalProcess {
  on(event: FatalEvent, listener: (reason: unknown) => void): unknown;
  exit(code: number): void;
}

/**
 * Logs an uncaught exception or unhandled rejection through the redacting pino logger and
 * exits with 1, so Bun never prints the raw error (stack, source excerpt) to stderr.
 * A thrown non-Error value is not logged, only its type: it may be anything (a secret string).
 * A `SyntaxError` in the cause chain (it may quote a request body) is logged by types only.
 * Also covers start-up failures such as a `Bun.serve` that cannot bind `API_HOST`.
 */
export function createFatalHandler(
  log: Logger,
  event: FatalEvent,
  exit: (code: number) => void,
): (reason: unknown) => void {
  return (reason) => {
    try {
      if (reason instanceof Error) log.fatal({ err: loggableError(reason), event }, 'fatal error');
      else
        log.fatal({ event, reasonType: reason === null ? 'null' : typeof reason }, 'fatal error');
    } finally {
      exit(1);
    }
  };
}

export function installFatalHandlers(log: Logger, proc: FatalProcess = process): void {
  let exiting = false;
  const exit = (code: number) => {
    if (exiting) return;
    exiting = true;
    proc.exit(code);
  };
  for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
    proc.on(event, createFatalHandler(log, event, exit));
  }
}
