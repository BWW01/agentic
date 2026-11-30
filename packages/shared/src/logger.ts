import pino from 'pino';
import type { DestinationStream, Level, Logger } from 'pino';

export const REDACTED = '[REDACTED]';

/** Field names that are always redacted (compared case-insensitively). */
const REDACTED_KEYS: ReadonlySet<string> = new Set([
  'password',
  'authorization',
  'cookie',
  'set-cookie',
]);

/** Field name suffixes that are always redacted (compared case-insensitively). */
const REDACTED_SUFFIXES: readonly string[] = ['_key', '_secret', '_hash'];

/**
 * Whether a log field with this name must be redacted (SPEC 8.4 + M0 plan):
 * `password`, `authorization`, `cookie`, `set-cookie`, `*_KEY`, `*_SECRET`, `*_HASH`.
 */
export function isSensitiveKey(key: string): boolean {
  const lower = key.toLowerCase();
  return REDACTED_KEYS.has(lower) || REDACTED_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Returns a deep copy of `value` in which every sensitive field is replaced by `[REDACTED]`.
 * Only plain objects and arrays are traversed; other values (Error, Date, class instances)
 * are passed through unchanged so pino's serializers can handle them. Circular references
 * are replaced by `[Circular]`. The input is never mutated.
 */
export function redactSecrets(value: unknown): unknown {
  return redact(value, new WeakSet());
}

function redact(value: unknown, seen: WeakSet<object>): unknown {
  if (Array.isArray(value)) {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const out = value.map((item) => redact(item, seen));
    seen.delete(value);
    return out;
  }
  if (isPlainObject(value)) {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      out[key] = isSensitiveKey(key) ? REDACTED : redact(item, seen);
    }
    seen.delete(value);
    return out;
  }
  return value;
}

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

const REDACTION_FAILED_LINE = `${JSON.stringify({
  level: 'error',
  msg: 'log line dropped: redaction failed',
})}\n`;

/**
 * Redacts one serialized pino JSON line. Fails closed: a line that cannot be parsed
 * is replaced by a fixed error line instead of being written unredacted.
 */
export function redactLogLine(line: string): string {
  const hasNewline = line.endsWith('\n');
  try {
    const parsed: unknown = JSON.parse(hasNewline ? line.slice(0, -1) : line);
    return JSON.stringify(redactSecrets(parsed)) + (hasNewline ? '\n' : '');
  } catch {
    return REDACTION_FAILED_LINE;
  }
}

/**
 * Creates a structured JSON logger (pino) for a service or module.
 * Every field of every line (log objects, child bindings, serialized errors) is redacted
 * with {@link redactSecrets}. Message strings are not inspected, so never interpolate
 * secrets into them.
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
      streamWrite: redactLogLine,
    },
  };
  return options.destination ? pino(pinoOptions, options.destination) : pino(pinoOptions);
}

export type { Logger };
