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
 * `setcookie` is covered by `cookie`. `pass` and `auth` have a separate, word-boundary rule
 * ({@link WORD_BOUNDARY_SENSITIVE}) so that `bypass`, `compass` or `oauth` are not matched.
 */
const SENSITIVE_SUFFIXES: readonly string[] = [
  'key',
  'keys',
  'secret',
  'secrets',
  'hash',
  'hashes',
  'password',
  'passwords',
  'passwd',
  'passphrase',
  'pwd',
  'token',
  'bearer',
  'jwt',
  'authorization',
  'cookie',
  'cookies',
  'session',
  'credential',
  'credentials',
];

/**
 * `pass` / `auth` as the last word of the key: at the start, after a separator, or as a
 * camelCase word (`dbPass`, `SMTP_PASS`, `basicAuth`, `proxy-auth`). Glued lowercase or
 * uppercase words (`bypass`, `BYPASS`, `compass`, `oauth`, `OAuth`) do not match.
 * Applied to the NFKC-normalized key without format characters and trailing separators.
 */
const WORD_BOUNDARY_SENSITIVE =
  /(?:(?:^|[^\p{L}\p{N}])(?:pass|auth)|(?:^|[^\p{L}\p{N}]|[\p{Ll}\p{N}])(?:Pass|PASS|Auth|AUTH))$/u;

/**
 * Exact normalized keys that hold git commit hashes, which are public identifiers logged on
 * purpose (SPEC 5.x merge reports). The value is kept only if it looks like a git object id
 * ({@link GIT_HASH}); any other value is redacted.
 */
const COMMIT_HASH_KEYS: ReadonlySet<string> = new Set(['commithash', 'mergecommithash']);
const GIT_HASH = /^[0-9a-f]{7,64}$/i;

/**
 * Keys ending in `tokens` usually hold token-usage counters (`input_tokens`, SPEC 4.x), which
 * must stay visible. Their value is kept only if it is a number, bigint, boolean or null;
 * anything else (e.g. `accessTokens: ['…']`) is redacted.
 */
const TOKENS_SUFFIX = 'tokens';

/** String values of keys ending in one of these get URL redaction (userinfo + query params). */
const URL_SUFFIXES: readonly string[] = ['url', 'uri', 'dsn', 'connectionstring'];

/**
 * Objects and arrays nested deeper than this are replaced by `[REDACTED]` as a whole, so very
 * deep input can neither overflow the stack nor be passed through unredacted.
 */
export const MAX_REDACT_DEPTH = 64;

const FORMAT_CHARS = /\p{Cf}/gu;
const KEY_SEPARATORS = /[-_.\s]/g;

function isAscii(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) if (value.charCodeAt(i) > 0x7e) return false;
  return true;
}

/**
 * NFKC-normalizes `key` and removes format characters (zero-width space, joiners, BOM).
 * Printable-ASCII keys (the common case) are already normalized and are returned as is.
 */
function cleanKey(key: string): string {
  return isAscii(key) ? key : key.normalize('NFKC').replace(FORMAT_CHARS, '');
}

/**
 * NFKC-normalizes `key`, removes format characters (`\p{Cf}`), lowercases it and strips `-`,
 * `_`, `.` and whitespace (including trailing whitespace).
 */
export function normalizeKey(key: string): string {
  return cleanKey(key).toLowerCase().replace(KEY_SEPARATORS, '');
}

/*
 * Suffix lists compiled into end-anchored alternations of literals: a single pass per key,
 * markedly faster than looping over `endsWith`, and linear in the key length.
 */
function suffixPattern(suffixes: readonly string[]): RegExp {
  return new RegExp(`(?:${suffixes.join('|')})$`);
}

const SENSITIVE_RE = suffixPattern(SENSITIVE_SUFFIXES);
const URL_RE = suffixPattern(URL_SUFFIXES);

function isSeparatorCode(code: number): boolean {
  return code === 0x2d || code === 0x5f || code === 0x2e || isWhitespaceCode(code);
}

/** Matches the characters of the regex `\s`. */
function isWhitespaceCode(code: number): boolean {
  return (
    (code >= 0x09 && code <= 0x0d) ||
    code === 0x20 ||
    code === 0x85 ||
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

/** Removes trailing separators with a plain loop (an end-anchored regex could be quadratic). */
function trimTrailingSeparators(value: string): string {
  let end = value.length;
  while (end > 0 && isSeparatorCode(value.charCodeAt(end - 1))) end -= 1;
  return value.slice(0, end);
}

type KeyKind = 'secret' | 'tokens' | 'commithash' | 'url' | 'plain';

function classifyKey(key: string): KeyKind {
  const cleaned = cleanKey(key);
  const normalized = cleaned.toLowerCase().replace(KEY_SEPARATORS, '');
  if (COMMIT_HASH_KEYS.has(normalized)) return 'commithash';
  if (SENSITIVE_RE.test(normalized)) return 'secret';
  if (
    (normalized.endsWith('pass') || normalized.endsWith('auth')) &&
    WORD_BOUNDARY_SENSITIVE.test(trimTrailingSeparators(cleaned))
  ) {
    return 'secret';
  }
  if (normalized.endsWith(TOKENS_SUFFIX)) return 'tokens';
  if (URL_RE.test(normalized)) return 'url';
  return 'plain';
}

/**
 * Whether a field with this name is always redacted as a whole, e.g. `password`, `API_KEY`,
 * `x-api-key`, `apiKey`, `tokenHash`, `access_token`, `Proxy-Authorization`, `Set-Cookie`,
 * `session`, `credentials`, `passphrase`, `jwt`, `dbPass`, `basicAuth`.
 * Not sensitive: `keyboard`, `sessionId`, `bypass`, `authMode`.
 * Keys with a value-dependent rule (`*tokens`, `commitHash`) return `false` here; only
 * {@link redactValue} sees their values.
 */
export function isSensitiveKey(key: string): boolean {
  return classifyKey(key) === 'secret';
}

/** Whether the string value of this field is a URL/DSN that gets URL redaction. */
export function isUrlKey(key: string): boolean {
  return URL_RE.test(normalizeKey(key));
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

const AT = 0x40;

function isUserStopCode(code: number): boolean {
  // `:` `@` `/` `?` `#` or whitespace end the user part of `scheme://user:`
  return (
    code === 0x3a ||
    code === AT ||
    code === 0x2f ||
    code === 0x3f ||
    code === 0x23 ||
    isWhitespaceCode(code)
  );
}

/**
 * Replaces the password of every `scheme://user:password@` with `[REDACTED]`, scanning by hand
 * in linear time.
 *
 * For each `://user:` the password is everything up to the LAST `@` of the candidate, which is
 * the whitespace-free run cut at the next `://` (fail closed): a raw `@`, `:`, `/`, `?` or `#`
 * inside the password can never leak (a raw `://` or whitespace in it could). The price is
 * over-redaction when the path or query also contains an `@` (`https://u:p@h/x?mail=a@b`, or
 * `ssh://host:22/repo@main` without any userinfo); accepted. A `://user:` with no `@` after it
 * in the candidate (e.g. `http://localhost:3001/health`) is left alone. Candidates are disjoint
 * and each run is scanned forward once, so the cost stays linear.
 */
function redactUserinfo(s: string): string {
  const length = s.length;
  let out = '';
  let copied = 0;
  let from = 0;
  // End of the current whitespace-free run (cached: each run is scanned forward once).
  let runEnd = -1;

  for (;;) {
    const idx = s.indexOf('://', from);
    if (idx === -1) break;
    let j = idx + 3;
    while (j < length && !isUserStopCode(s.charCodeAt(j))) j += 1;
    if (j >= length || s.charCodeAt(j) !== 0x3a) {
      from = idx + 3;
      continue;
    }
    const passStart = j + 1;
    if (passStart >= runEnd) {
      runEnd = passStart;
      while (runEnd < length && !isWhitespaceCode(s.charCodeAt(runEnd))) runEnd += 1;
    }
    // The candidate also ends where the next `://` starts (comma-joined URL lists).
    const nextScheme = s.indexOf('://', passStart);
    const segmentEnd = nextScheme !== -1 && nextScheme < runEnd ? nextScheme : runEnd;
    let at = segmentEnd - 1;
    while (at >= passStart && s.charCodeAt(at) !== AT) at -= 1;
    if (at < passStart) {
      from = passStart;
      continue;
    }
    out += s.slice(copied, passStart) + REDACTED;
    copied = at;
    from = at + 1;
  }
  return copied === 0 ? s : out + s.slice(copied);
}

/*
 * Regex notes (no catastrophic backtracking):
 * - URL userinfo is handled by the hand-written linear scanner above.
 * - ANTHROPIC_KEY starts at a literal prefix and uses a single character class. The one-char
 *   lookbehind skips words that merely contain the prefix (`task-ant-…`).
 * - URL_PARAM only starts after a separator; the name class excludes `=`, so a failed attempt
 *   costs at most one forward and one backward scan of that segment.
 */
const ANTHROPIC_KEY = /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]+/g;
const URL_PARAM = /(^|[?&;\s])([^=&;\s?#]+)=([^&;\s#]*)/g;

/**
 * Content-based redaction of one string, independent of its key:
 * `scheme://user:pass@host` → `scheme://user:[REDACTED]@host`, `sk-ant-…` → `[REDACTED]`.
 */
export function redactString(value: string): string {
  let out = value;
  if (out.includes('://')) out = redactUserinfo(out);
  if (out.includes('sk-ant-')) out = out.replace(ANTHROPIC_KEY, REDACTED);
  return out;
}

/**
 * Redaction for URL/DSN values (`DATABASE_URL`, `*_url`, `*_dsn`): {@link redactString} plus
 * the values of sensitive query / key-value parameters (`?access_token=…`, `password=…`,
 * `Pwd=…`, `pass=…`).
 */
export function redactUrl(value: string): string {
  return redactString(value).replace(URL_PARAM, (match, prefix: string, name: string) =>
    isSensitiveKey(name) ? `${prefix}${name}=${REDACTED}` : match,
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
 * Circular references become `[Circular]`; objects and arrays deeper than
 * {@link MAX_REDACT_DEPTH} become `[REDACTED]` (fail closed, never throws on deep input).
 * A `__proto__` key is kept as an own property and never changes the prototype of the output.
 * Object keys themselves are not rewritten.
 */
export function redactValue(value: unknown): unknown {
  return walk(value, new WeakSet(), 0);
}

function walk(value: unknown, seen: WeakSet<object>, depth: number): unknown {
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) {
    if (depth >= MAX_REDACT_DEPTH) return REDACTED;
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const out = value.map((item) => walk(item, seen, depth + 1));
    seen.delete(value);
    return out;
  }
  if (isPlainObject(value)) {
    if (depth >= MAX_REDACT_DEPTH) return REDACTED;
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const redacted = redactEntry(key, item, seen, depth + 1);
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

function redactEntry(key: string, item: unknown, seen: WeakSet<object>, depth: number): unknown {
  switch (cachedKeyKind(key)) {
    case 'secret':
      return REDACTED;
    case 'tokens':
      return isCounter(item) ? item : REDACTED;
    case 'commithash':
      return typeof item === 'string' && GIT_HASH.test(item) ? item : REDACTED;
    case 'url':
      return typeof item === 'string' ? redactUrl(item) : walk(item, seen, depth);
    case 'plain':
      return walk(item, seen, depth);
  }
}
