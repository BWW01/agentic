import pino from 'pino';
import type { DestinationStream, Level, Logger } from 'pino';
import { redactString, redactValue } from './redact.ts';

export interface LoggerOptions {
  /** Minimum level; defaults to `LOG_LEVEL` env or `info`. */
  level?: Level | 'silent';
  /** Output stream; defaults to stdout. Mainly for tests. */
  destination?: DestinationStream;
}

const LEVELS: ReadonlySet<string> = new Set([
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent',
]);

function defaultLevel(): Level | 'silent' {
  const fromEnv = process.env.LOG_LEVEL;
  return fromEnv !== undefined && LEVELS.has(fromEnv) ? (fromEnv as Level | 'silent') : 'info';
}

const REDACTION_FAILED_MSG = 'log line dropped: redaction failed';

/**
 * The fixed line written instead of a line that could not be redacted. It carries the logger
 * `name` and the current `time` so the source can be found, but nothing from the dropped line.
 */
function redactionFailedLine(name: string | undefined): string {
  const record: Record<string, string> = { level: 'error', time: new Date().toISOString() };
  if (name !== undefined) record.name = redactString(name);
  record.msg = REDACTION_FAILED_MSG;
  return `${JSON.stringify(record)}\n`;
}

/**
 * Redacts one serialized pino JSON line with {@link redactValue} (key- and content-based).
 * Fails closed: a line that cannot be parsed or redacted (e.g. truncated JSON, nesting too
 * deep) is replaced by a fixed error line that contains only `level`, `time`, `name` and `msg`.
 */
export function redactLogLine(line: string, name?: string): string {
  const hasNewline = line.endsWith('\n');
  try {
    const parsed: unknown = JSON.parse(hasNewline ? line.slice(0, -1) : line);
    return JSON.stringify(redactValue(parsed)) + (hasNewline ? '\n' : '');
  } catch {
    return redactionFailedLine(name);
  }
}

/**
 * Creates a structured JSON logger (pino) for a service or module.
 * Every line (log objects, child bindings, serialized errors, messages) is redacted with
 * {@link redactValue}. Message strings only get content-based redaction (URL passwords,
 * `sk-ant-` keys), so never interpolate other secrets into them.
 */
export function createLogger(name: string, options: LoggerOptions = {}): Logger {
  const pinoOptions: pino.LoggerOptions = {
    name,
    level: options.level ?? defaultLevel(),
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
    hooks: {
      // Single redaction point on the final serialized line, so log objects, child
      // bindings and serialized errors are all covered.
      streamWrite: (line) => redactLogLine(line, name),
    },
  };
  return options.destination ? pino(pinoOptions, options.destination) : pino(pinoOptions);
}

export type { Logger };
