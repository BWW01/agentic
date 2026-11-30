/**
 * Secret redaction shared by the logger (SPEC 8.4) and, from M3 on, by RunEvents (SPEC 8.1).
 *
 * Two independent layers:
 * 1. Key based: a field whose (normalized) name looks sensitive is replaced by `[REDACTED]`
 *    as a whole, whatever its value is.
 * 2. Content based: every string value (wherever it is, e.g. `msg`, `err.message`, `err.stack`)
 *    is scanned for embedded credentials: URL userinfo passwords and Anthropic API keys.
 *
 * All functions are pure: the input is never mutated.
 */

export const REDACTED = '[REDACTED]';

/**
 * A normalized key is sensitive when it equals or ends with one of these.
 * Plurals are listed explicitly; `tokens` is deliberately NOT here (see {@link TOKENS_SUFFIX}).
 * `setcookie` is covered by `cookie`.
 */
const SENSITIVE_SUFFIXES: readonly string[] = [
  'key',
  'keys',
  'secret',
  'secrets',
  'hash',
  'password',
  'passwords',
  'passwd',
  'token',
  'authorization',
  'cookie',
  'cookies',
  'session',
  'credential',
  'credentials',
];

/**
 * Normalized key suffixes that would match {@link SENSITIVE_SUFFIXES} but are known to hold
 * public identifiers. Git commit hashes are logged on purpose (SPEC 5.x merge reports).
 */
const NON_SENSITIVE_SUFFIXES: readonly string[] = ['commithash'];

/**
 * Keys ending in `tokens` usually hold token-usage counters (`input_tokens`, SPEC 4.x), which
 * must stay visible. Their value is kept only if it is a number, bigint, boolean or null;
 * anything else (e.g. `accessTokens: ['…']`) is redacted.
 */
const TOKENS_SUFFIX = 'tokens';

/** String values of keys ending in one of these get URL redaction (userinfo + query params). */
const URL_SUFFIXES: readonly string[] = ['url', 'uri', 'dsn', 'connectionstring'];

/** URL/DSN parameter names that are secrets but are not caught by {@link isSensitiveKey}. */
const EXTRA_SENSITIVE_PARAMS: ReadonlySet<string> = new Set(['pwd', 'pass']);

const KEY_SEPARATORS = /[-_.\s]/g;

/** Lowercases `key` and strips `-`, `_`, `.` and whitespace (including trailing whitespace). */
export function normalizeKey(key: string): string {
  return key.toLowerCase().replace(KEY_SEPARATORS, '');
}

/*
 * Suffix lists compiled into end-anchored alternations of literals: a single pass per key,
 * markedly faster than looping over `endsWith`, and linear in the key length.
 */
function suffixPattern(suffixes: readonly string[]): RegExp {
  return new RegExp(`(?:${suffixes.join('|')})$`);
}

const SENSITIVE_RE = suffixPattern(SENSITIVE_SUFFIXES);
const NON_SENSITIVE_RE = suffixPattern(NON_SENSITIVE_SUFFIXES);
const URL_RE = suffixPattern(URL_SUFFIXES);

function isSensitiveNormalized(normalized: string): boolean {
  return SENSITIVE_RE.test(normalized) && !NON_SENSITIVE_RE.test(normalized);
}

/**
 * Whether a field with this name must be redacted as a whole, e.g. `password`, `API_KEY`,
 * `x-api-key`, `apiKey`, `tokenHash`, `access_token`, `Proxy-Authorization`, `Set-Cookie`,
 * `session`, `credentials`. Not sensitive: `keyboard`, `sessionId`, `input_tokens`, `commitHash`.
 */
export function isSensitiveKey(key: string): boolean {
  return isSensitiveNormalized(normalizeKey(key));
}

/** Whether the string value of this field is a URL/DSN that gets URL redaction. */
export function isUrlKey(key: string): boolean {
  return URL_RE.test(normalizeKey(key));
}

type KeyKind = 'secret' | 'tokens' | 'url' | 'plain';

function classifyKey(key: string): KeyKind {
  const normalized = normalizeKey(key);
  if (isSensitiveNormalized(normalized)) return 'secret';
  if (normalized.endsWith(TOKENS_SUFFIX)) return 'tokens';
  if (URL_RE.test(normalized)) return 'url';
  return 'plain';
}

/** Log keys have low cardinality; a small bounded cache keeps redaction of big payloads cheap. */
const KEY_CACHE_LIMIT = 4096;
const keyCache = new Map<string, KeyKind>();

function cachedKeyKind(key: string): KeyKind {
  let kind = keyCache.get(key);
  if (kind === undefined) {
    kind = classifyKey(key);
    if (keyCache.size >= KEY_CACHE_LIMIT) keyCache.clear();
    keyCache.set(key, kind);
  }
  return kind;
}

/*
 * Regex notes (no catastrophic backtracking):
 * - URL_USERINFO only starts at a literal `://`. The user part cannot contain `:`, so it ends at
 *   the first `:`; the password part runs to the last `@` before a `/ ? #` or whitespace. Every
 *   segment is scanned at most twice, so the cost is linear in the string length.
 * - ANTHROPIC_KEY starts at a literal prefix and uses a single character class. The one-char
 *   lookbehind skips words that merely contain the prefix (`task-ant-…`).
 * - URL_PARAM only starts after a separator; the name class excludes `=`, so a failed attempt
 *   costs at most one forward and one backward scan of that segment.
 */
const URL_USERINFO = /:\/\/([^\s:@/?#]*):[^\s/?#]*@/g;
const ANTHROPIC_KEY = /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]+/g;
const URL_PARAM = /(^|[?&;\s])([^=&;\s?#]+)=([^&;\s#]*)/g;

/**
 * Content-based redaction of one string, independent of its key:
 * `scheme://user:pass@host` → `scheme://user:[REDACTED]@host`, `sk-ant-…` → `[REDACTED]`.
 */
export function redactString(value: string): string {
  let out = value;
  if (out.includes('://')) out = out.replace(URL_USERINFO, `://$1:${REDACTED}@`);
  if (out.includes('sk-ant-')) out = out.replace(ANTHROPIC_KEY, REDACTED);
  return out;
}

/**
 * Redaction for URL/DSN values (`DATABASE_URL`, `*_url`, `*_dsn`): {@link redactString} plus
 * the values of sensitive query / key-value parameters (`?access_token=…`, `password=…`).
 */
export function redactUrl(value: string): string {
  return redactString(value).replace(URL_PARAM, (match, prefix: string, name: string) =>
    isSensitiveKey(name) || EXTRA_SENSITIVE_PARAMS.has(name.toLowerCase())
      ? `${prefix}${name}=${REDACTED}`
      : match,
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isCounter(value: unknown): boolean {
  return (
    value === null ||
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
  );
}

/**
 * Returns a deep copy of `value` with every secret replaced (see the module comment).
 *
 * Meant for JSON-like data: only plain objects, null-prototype objects and arrays are traversed.
 * Other objects (Error, Date, Map, class instances) are returned unchanged, so serialize them
 * first (the logger redacts the final JSON line, where they are already plain data).
 * Circular references become `[Circular]`. A `__proto__` key is kept as an own property and
 * never changes the prototype of the output. Object keys themselves are not rewritten.
 */
export function redactValue(value: unknown): unknown {
  return walk(value, new WeakSet());
}

function walk(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const out = value.map((item) => walk(item, seen));
    seen.delete(value);
    return out;
  }
  if (isPlainObject(value)) {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const redacted = redactEntry(key, item, seen);
      if (key === '__proto__') {
        Object.defineProperty(out, key, {
          value: redacted,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      } else {
        out[key] = redacted;
      }
    }
    seen.delete(value);
    return out;
  }
  return value;
}

function redactEntry(key: string, item: unknown, seen: WeakSet<object>): unknown {
  switch (cachedKeyKind(key)) {
    case 'secret':
      return REDACTED;
    case 'tokens':
      return isCounter(item) ? item : REDACTED;
    case 'url':
      return typeof item === 'string' ? redactUrl(item) : walk(item, seen);
    case 'plain':
      return walk(item, seen);
  }
}
