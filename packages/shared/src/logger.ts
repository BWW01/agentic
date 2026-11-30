import pino from 'pino';
import type { DestinationStream, Level, Logger } from 'pino';
import { REDACTED, redactString, redactValue } from './redact.ts';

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

/** `%s`, `%d`, `%i`, `%f`: pino prints these arguments with `String()` / `Number()`. */
const TEXT_PLACEHOLDERS: ReadonlySet<number> = new Set([0x73, 0x64, 0x69, 0x66]);
const NO_TEXT_ARGS: ReadonlySet<number> = new Set();

/**
 * Indexes of the format arguments that `format` prints as text, following pino's formatter
 * (quick-format-unescaped): every `%` + character consumes one argument, except `%%`.
 */
function textArgIndexes(format: string): ReadonlySet<number> {
  const indexes = new Set<number>();
  let arg = 0;
  for (let i = 0; i + 1 < format.length; i += 1) {
    if (format.charCodeAt(i) !== 0x25) continue;
    i += 1;
    const placeholder = format.charCodeAt(i);
    if (placeholder === 0x25) continue;
    if (TEXT_PLACEHOLDERS.has(placeholder)) indexes.add(arg);
    arg += 1;
  }
  return indexes;
}

/**
 * A redacted plain-data copy of a format argument: exactly what `%j`/`%o` would print, with
 * {@link redactValue} applied. Unserializable values (circular, BigInt) become `[REDACTED]`.
 */
function toRedactedData(value: object): unknown {
  try {
    const json = JSON.stringify(value);
    return json === undefined ? REDACTED : redactValue(JSON.parse(json));
  } catch {
    return REDACTED;
  }
}

/**
 * Redacts the arguments of a log call before pino formats them into `msg` (where key-based
 * redaction can no longer see them). The merge object (first argument) is left alone: it
 * becomes fields of the JSON line, which {@link redactLogLine} redacts. Every object argument
 * after it is replaced by a redacted copy (fail closed: `%j`, `%o`, `%O`, a non-string message,
 * unmatched extras), except the ones printed as text by `%s`/`%d`/`%i`/`%f`, whose output is
 * already covered by the content-based redaction of `msg`.
 *
 * `msgPrefix` is the logger's `msgPrefix` (child option). pino prepends it to the message before
 * formatting, so its placeholders consume format arguments too and must be counted with it.
 */
export function redactLogArgs(args: readonly unknown[], msgPrefix?: string): unknown[] {
  const first = args[0];
  const msgIndex = first === undefined || typeof first === 'object' ? 1 : 0;
  const msg = args[msgIndex];
  if (args.length <= msgIndex + 1 && (msg === null || typeof msg !== 'object')) return [...args];
  const textArgs = typeof msg === 'string' ? textArgIndexes((msgPrefix ?? '') + msg) : NO_TEXT_ARGS;
  return args.map((arg, i) => {
    if (i < msgIndex || arg === null || typeof arg !== 'object') return arg;
    if (i > msgIndex && textArgs.has(i - msgIndex - 1)) return arg;
    return toRedactedData(arg);
  });
}

/**
 * Creates a structured JSON logger (pino) for a service or module.
 * Every line (log objects, child bindings, serialized errors, messages) is redacted with
 * {@link redactValue}. Object format arguments (`%j`, `%o`) are redacted before formatting
 * ({@link redactLogArgs}). The final message text only gets content-based redaction (URL
 * passwords, `sk-ant-` keys), so never interpolate other secrets into it as text.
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
      logMethod(args, method) {
        method.apply(this, redactLogArgs(args, this.msgPrefix) as Parameters<pino.LogFn>);
      },
      // Single redaction point on the final serialized line, so log objects, child
      // bindings and serialized errors are all covered.
      streamWrite: (line) => redactLogLine(line, name),
    },
  };
  return options.destination ? pino(pinoOptions, options.destination) : pino(pinoOptions);
}

export type { Logger };
