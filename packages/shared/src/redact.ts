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
  // Abbreviations (T1c security 3.): `pw`, `dbPw`, `creds`, `dbCreds`, `csrf`, `as_csrf`.
  'pw',
  'creds',
  'csrf',
  'xsrf',
  'totp',
];

/**
 * A normalized key is sensitive when it CONTAINS one of these strong words anywhere, so derived
 * names such as `passwordConfirm`, `password_confirmation`, `secretValue`, `privateKeyPem` or
 * `apiKeyEncrypted` are redacted. This deliberately over-redacts look-alikes (`passwordPolicy`,
 * `secretaryName`, `cookieConsent`); that is the safe failure mode. Checked before every
 * exception, so `passwordTokens` or `secretCommitHash` are always redacted.
 */
const SENSITIVE_WORDS: readonly string[] = [
  'password',
  'passwd',
  'passphrase',
  'secret',
  'apikey',
  'privatekey',
  'credential',
  'authorization',
  'cookie',
];

/**
 * Decorations dropped (repeatedly, case-insensitively) from the end of a key before the suffix
 * rules, so a qualified or versioned name counts as its base word (T1c security 1.):
 * encoding qualifiers (`master_key_b64_enc`, `signingKeyHex`, `session_token_raw`) and neutral
 * words (`tokenValue`, `authHeader`, `MASTER_KEY_OLD`, `keyMaterial`). A version suffix
 * `v<digits>` (`JWT_V2`) and trailing digits and punctuation are dropped too. A word is only
 * dropped if something remains (`value` alone stays `value`).
 *
 * This over-redacts look-alikes on purpose (`hash_value`, `sessionData`, `tokenString`): the
 * safe failure mode. `*tokens` and `commitHash` keep their value-dependent rules
 * (`input_tokens_old`, `commitHashValue`).
 */
const KEY_DECORATIONS: readonly string[] = [
  // encoding qualifiers
  'b64',
  'b64url',
  'base64',
  'base64url',
  'hex',
  'pem',
  'enc',
  'encoded',
  'encrypted',
  'ciphertext',
  'raw',
  'bytes',
  // neutral words
  'value',
  'header',
  'material',
  'data',
  'input',
  'text',
  'plain',
  'str',
  'string',
  'old',
  'new',
  'prev',
  'previous',
  'current',
  'next',
  'primary',
  'secondary',
  'backup',
  'confirm',
  'confirmation',
  'repeat',
];

/**
 * Short words that are sensitive only as the last word of the key: at the start, after a
 * separator, or as a camelCase word (`dbPass`, `SMTP_PASS`, `basicAuth`, `proxy-auth`,
 * `connect.sid`, `userPin`, `sms_otp`). Glued lowercase or uppercase words (`bypass`, `BYPASS`,
 * `compass`, `oauth`, `OAuth`, `spin`, `SPIN`) do not match.
 * Applied to the NFKC-normalized key without format characters and decorations
 * ({@link stripKeyDecorations}: `db_pass1`, `dbPass:`, `authHeader`).
 */
const BOUNDARY_WORDS: readonly string[] = ['pass', 'auth', 'sid', 'pin', 'otp'];
const WORD_BOUNDARY_SENSITIVE =
  /(?:(?:^|[^\p{L}\p{N}])(?:pass|auth|sid|pin|otp)|(?:^|[^\p{L}\p{N}]|[\p{Ll}\p{N}])(?:Pass|PASS|Auth|AUTH|Sid|SID|Pin|PIN|Otp|OTP))$/u;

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
// Unanchored alternation of short literals: linear in the key length.
const SENSITIVE_WORD_RE = new RegExp(SENSITIVE_WORDS.join('|'));

function isAsciiLetterCode(code: number): boolean {
  return (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

function isAsciiDigitCode(code: number): boolean {
  return code >= 0x30 && code <= 0x39;
}

/**
 * Trailing "noise" after the last word of a key: whitespace and every printable ASCII character
 * that is not a letter (`-` `_` `.` `:` `[` `]` `'` `"` …), and digits unless `keepDigits`.
 * Non-ASCII letters and digits are never noise.
 */
function isTrailingNoiseCode(code: number, keepDigits: boolean): boolean {
  if (code > 0x7e) return isWhitespaceCode(code);
  if (isAsciiLetterCode(code)) return false;
  return !(keepDigits && isAsciiDigitCode(code));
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

/** End index of `value[0, end)` without its trailing noise (a plain loop, never quadratic). */
function trimNoiseEnd(value: string, end: number, keepDigits: boolean): number {
  let i = end;
  while (i > 0 && isTrailingNoiseCode(value.charCodeAt(i - 1), keepDigits)) i -= 1;
  return i;
}

/** Whether `value[0, end)` ends with the lowercase ASCII `word`, ignoring ASCII case. */
function endsWithWordAt(value: string, end: number, word: string): boolean {
  const start = end - word.length;
  if (start <= 0) return false; // something must remain before the word
  for (let i = 0; i < word.length; i += 1) {
    let code = value.charCodeAt(start + i);
    if (code >= 0x41 && code <= 0x5a) code += 0x20;
    if (code !== word.charCodeAt(i)) return false;
  }
  return true;
}

/** End index without one trailing decoration word or `v<digits>`, or `end` if there is none. */
function stripOneDecoration(value: string, end: number): number {
  let i = end;
  while (i > 0 && isAsciiDigitCode(value.charCodeAt(i - 1))) i -= 1;
  if (i < end && i > 1 && (value.charCodeAt(i - 1) | 0x20) === 0x76) return i - 1; // `v`/`V`
  for (const word of KEY_DECORATIONS) {
    if (endsWithWordAt(value, end, word)) return end - word.length;
  }
  return end;
}

/**
 * The last word of a cleaned key, without decorations: trailing punctuation, digits, `v<n>`
 * versions and {@link KEY_DECORATIONS}, repeatedly. `password:` → `password`,
 * `user[password]` → `user[password`, `apikey1` → `apikey`, `master_key_b64_enc` → `master_key`,
 * `MASTER_KEY_V2` → `MASTER_KEY`, `basicAuthHeader` → `basicAuth`. Index based, so the cost is
 * linear in the key length times the (constant) size of the word list.
 */
function stripKeyDecorations(cleaned: string): string {
  let end = cleaned.length;
  for (;;) {
    end = trimNoiseEnd(cleaned, end, true);
    const stripped = stripOneDecoration(cleaned, end);
    if (stripped !== end) {
      end = stripped;
      continue;
    }
    const trimmed = trimNoiseEnd(cleaned, end, false);
    if (trimmed === end) return cleaned.slice(0, end);
    end = trimmed;
  }
}

type KeyKind = 'secret' | 'tokens' | 'commithash' | 'url' | 'plain';

function classifyKey(key: string): KeyKind {
  const cleaned = cleanKey(key);
  const normalized = cleaned.toLowerCase().replace(KEY_SEPARATORS, '');
  if (SENSITIVE_WORD_RE.test(normalized)) return 'secret';
  const stripped = stripKeyDecorations(cleaned);
  const base = stripped.toLowerCase().replace(KEY_SEPARATORS, '');
  if (COMMIT_HASH_KEYS.has(base)) return 'commithash';
  if (SENSITIVE_RE.test(base)) return 'secret';
  if (
    BOUNDARY_WORDS.some((word) => base.endsWith(word)) &&
    WORD_BOUNDARY_SENSITIVE.test(stripped)
  ) {
    return 'secret';
  }
  if (base.endsWith(TOKENS_SUFFIX)) return 'tokens';
  if (URL_RE.test(base)) return 'url';
  return 'plain';
}

/**
 * Whether a field with this name is always redacted as a whole, e.g. `password`, `API_KEY`,
 * `x-api-key`, `apiKey`, `tokenHash`, `access_token`, `Proxy-Authorization`, `Set-Cookie`,
 * `session`, `credentials`, `passphrase`, `jwt`, `dbPass`, `basicAuth`, and derived names:
 * `Password2`, `passwordConfirm`, `user[password]`, `secretValue`, `apiKey1`, `master_key_b64`.
 * Over-redacted on purpose: `passwordPolicy`, `secretaryName`, `cookieConsent`.
 * Not sensitive: `keyboard`, `sessionId`, `bypass`, `authMode`.
 * Keys with a value-dependent rule (`*tokens`, `commitHash`) return `false` here; only
 * {@link redactValue} sees their values.
 */
export function isSensitiveKey(key: string): boolean {
  return classifyKey(key) === 'secret';
}

/** Whether the string value of this field is a URL/DSN that gets URL redaction. */
export function isUrlKey(key: string): boolean {
  return URL_RE.test(normalizeKey(stripKeyDecorations(cleanKey(key))));
}

/**
 * Log keys have low cardinality; a small bounded cache keeps redaction of big payloads cheap.
 * Keys longer than {@link KEY_CACHE_MAX_KEY_LENGTH} are classified but never stored, so a
 * payload with many huge keys cannot pin memory (at most 4096 × 256 characters).
 */
const KEY_CACHE_LIMIT = 4096;
const KEY_CACHE_MAX_KEY_LENGTH = 256;
const keyCache = new Map<string, KeyKind>();

/** @internal Test hook: whether the classification of `key` is currently cached. */
export function isKeyCached(key: string): boolean {
  return keyCache.has(key);
}

function cachedKeyKind(key: string): KeyKind {
  let kind = keyCache.get(key);
  if (kind === undefined) {
    kind = classifyKey(key);
    if (key.length > KEY_CACHE_MAX_KEY_LENGTH) return kind;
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
 * - ANTHROPIC_KEY starts at a literal prefix and uses a single character class. There is
 *   deliberately no lookbehind: `Bearersk-ant-…`, `Bearer%20sk-ant-…`, `key%3Dsk-ant-…` and an
 *   escaped `\nsk-ant-…` inside JSON text must all match. The price is over-redaction of words
 *   that merely contain the prefix (`task-ant-colony` → `ta[REDACTED]`); accepted (fail closed).
 * - URL_PARAM only starts after a separator; the name class excludes `=`, so a failed attempt
 *   costs at most one forward and one backward scan of that segment.
 */
const ANTHROPIC_KEY = /sk-ant-[A-Za-z0-9_-]+/g;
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
