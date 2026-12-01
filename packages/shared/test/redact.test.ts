import { describe, expect, test } from 'bun:test';
import {
  isKeyCached,
  isSensitiveKey,
  MAX_REDACT_DEPTH,
  isUrlKey,
  normalizeKey,
  REDACTED,
  redactString,
  redactUrl,
  redactValue,
} from '../src/redact.ts';

// Obviously fake placeholder values only; never real secrets.
const SECRET = 'fake-secret-000';
const ANT_KEY = 'sk-ant-fake-000';
const PW = 'fake-pw-000';

describe('normalizeKey', () => {
  test.each([
    ['API_KEY', 'apikey'],
    ['x-api-key', 'xapikey'],
    ['X-Api-Key', 'xapikey'],
    ['apiKey', 'apikey'],
    ['api key', 'apikey'],
    ['API_KEY ', 'apikey'],
    ['db.password', 'dbpassword'],
    ['\tSet-Cookie\n', 'setcookie'],
  ])('%j -> %s', (key, expected) => {
    expect(normalizeKey(key)).toBe(expected);
  });
});

describe('isSensitiveKey', () => {
  test.each([
    // key
    'key',
    'apikey',
    'xapikey',
    'apiKey',
    'x-api-key',
    'X-Api-Key',
    'api key',
    'API_KEY ',
    'ANTHROPIC_API_KEY',
    'MASTER_KEY',
    'encrypted_api_key',
    'privateKey',
    'apiKeys',
    // secret
    'secret',
    'SESSION_SECRET',
    'clientSecret',
    'secrets',
    // hash
    'hash',
    'hashes',
    'passwordHashes',
    'tokenHash',
    'token_hash',
    'ADMIN_PASSWORD_HASH',
    // password / passwd
    'password',
    'POSTGRES_PASSWORD',
    'db_password',
    'dbPassword',
    'passwords',
    'passwd',
    // token
    'token',
    'access_token',
    'accessToken',
    'refresh-token',
    'oauth_token',
    // authorization
    'authorization',
    'Authorization',
    'proxy-authorization',
    'Proxy-Authorization',
    // cookie
    'cookie',
    'cookies',
    'set-cookie',
    'Set-Cookie',
    'setcookie',
    // session
    'session',
    'as_session',
    // credential(s)
    'credential',
    'credentials',
    'awsCredentials',
    // derived names: trailing digits / punctuation, encoding qualifiers, strong words inside
    'Password2',
    'password1',
    'passwordConfirm',
    'password_confirmation',
    'newPasswordRepeat',
    'user[password]',
    "headers['set-cookie']",
    'password:',
    'API_KEY:',
    'apiKey1',
    'access_token_2',
    'secretValue',
    'secret_value',
    'privateKeyPem',
    'master_key_b64',
    'signingKeyHex',
    'session_token_raw',
    'apiKeyEncrypted',
    'api_key_ciphertext',
    'Cookie2',
    'db_pass1',
    'dbPass:',
  ])('%j is sensitive', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  test.each([
    // look-alikes that do not end with a sensitive word
    'keyboard',
    'keyId',
    'key_id',
    'keys_count',
    'hashAlgorithm',
    'tokenType',
    'token_count',
    'authMode',
    'auth_mode',
    'authMethod',
    // session ids are opaque identifiers, not the session token itself (SPEC 4.x)
    'sessionId',
    'sdk_session_id',
    'sessions',
    // token usage must stay visible (handled by the value-aware `tokens` rule in redactValue)
    'tokens',
    'tokens_used',
    'input_tokens',
    'output_tokens',
    'cache_read_input_tokens',
    // git commit hashes are public identifiers (explicit exception)
    'commitHash',
    'merge_commit_hash',
    // other ordinary fields
    'msg',
    'level',
    'runId',
    'url',
    'DATABASE_URL',
    'user',
    '',
  ])('%j is not sensitive', (key) => {
    expect(isSensitiveKey(key)).toBe(false);
  });

  test('suffix match is intentionally broad: English words ending in "key" are redacted', () => {
    // Decision (T1b): no allowlist of ordinary words; over-redaction is the safe failure mode.
    expect(isSensitiveKey('monkey')).toBe(true);
    expect(isSensitiveKey('hockey')).toBe(true);
  });

  test.each([
    'passwordPolicy',
    'passwordLength',
    'secretary',
    'secretaryName',
    'secretName',
    'cookieName',
    'cookieConsent',
    'authorizationStatus',
    // T5a: `value` is a neutral decoration (`tokenValue`), so `hash_value` counts as `hash`.
    'hash_value',
  ])('strong words match anywhere in the key: %j is over-redacted on purpose', (key) => {
    // Decision (T1c): `password`, `secret`, `cookie`, … inside a key are always redacted.
    expect(isSensitiveKey(key)).toBe(true);
  });

  test.each(['sha256', 'md5', 'x509', 'hex', 'raw', 'bytes', 'keyboard2', 'tokenType1'])(
    'stripping digits / qualifiers does not make %j sensitive',
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );
});

describe('isUrlKey', () => {
  test.each(['url', 'DATABASE_URL', 'TEST_DATABASE_URL', 'webhookUrl', 'sentry_dsn', 'redisUri'])(
    '%j is a URL key',
    (key) => {
      expect(isUrlKey(key)).toBe(true);
    },
  );

  test.each(['urls', 'curl_version', 'dsnCount', 'host'])('%j is not a URL key', (key) => {
    expect(isUrlKey(key)).toBe(false);
  });

  test('a numbered URL key is still a URL key', () => {
    expect(isUrlKey('DATABASE_URL_2')).toBe(true);
  });
});

describe('redactString (content based)', () => {
  test.each([
    [`postgres://user:${PW}@localhost:5432/db`, `postgres://user:${REDACTED}@localhost:5432/db`],
    [`postgresql://u:${PW}@h`, `postgresql://u:${REDACTED}@h`],
    [`redis://:${PW}@cache:6379`, `redis://:${REDACTED}@cache:6379`],
    [`https://u:${PW}@example.com/x?y=1`, `https://u:${REDACTED}@example.com/x?y=1`],
    [`https://u:${PW}@h/x?mail=a@b.example`, `https://u:${REDACTED}@b.example`],
    // raw `@` and `:` inside the password: everything up to the last `@` is redacted
    [`postgres://u:p@ss:${PW}@h/db`, `postgres://u:${REDACTED}@h/db`],
    [
      `connect failed (postgres://a:${PW}@h1/db) retry mysql://b:${PW}@h2`,
      `connect failed (postgres://a:${REDACTED}@h1/db) retry mysql://b:${REDACTED}@h2`,
    ],
    [`git+ssh://git:${PW}@github.com/x.git`, `git+ssh://git:${REDACTED}@github.com/x.git`],
  ])('redacts URL userinfo password: %s', (input, expected) => {
    expect(redactString(input)).toBe(expected);
  });

  test.each([
    'https://example.com/path',
    'https://user@example.com/path',
    'http://localhost:3001/health',
    'mailto:someone@example.com',
    'no url here: a@b',
    '',
  ])('leaves URLs without a password unchanged: %s', (input) => {
    expect(redactString(input)).toBe(input);
  });

  test('host:port followed by a later "@" in the same run is over-redacted (fail closed)', () => {
    // Indistinguishable from a password with a raw `/`; accepted over-redaction.
    expect(redactString('ssh://host:22/repo@main')).toBe(`ssh://host:${REDACTED}@main`);
    expect(redactString('see http://h:80/x?mail=a@b.example now')).toBe(
      `see http://h:${REDACTED}@b.example now`,
    );
    // ...but only within the whitespace-free run.
    expect(redactString('http://h:80/x mail a@b')).toBe('http://h:80/x mail a@b');
  });

  test('raw "@", "/", "?" or "#" inside the password never leaks', () => {
    for (const pw of ['p@ss', 'p/ss', 'p?ss', 'p#ss', 'p@s/s', 'p/s@s']) {
      expect(redactString(`postgres://u:${pw}@h/db?x=1`)).toBe(`postgres://u:${REDACTED}@h/db?x=1`);
    }
  });

  test('a password URL and a later URL are both redacted, comma-joined or not', () => {
    expect(redactString(`a://u:${PW}@h/p,b://v:${PW}@h2/q`)).toBe(
      `a://u:${REDACTED}@h/p,b://v:${REDACTED}@h2/q`,
    );
    expect(redactString(`a://u:${PW}@h/p b://v:${PW}@h2/q`)).toBe(
      `a://u:${REDACTED}@h/p b://v:${REDACTED}@h2/q`,
    );
  });

  test.each([
    [ANT_KEY, REDACTED],
    [`x-api-key: ${ANT_KEY}`, `x-api-key: ${REDACTED}`],
    [`"${ANT_KEY}-more_chars"`, `"${REDACTED}"`],
    [`a ${ANT_KEY} b sk-ant-api03-fake_000 c`, `a ${REDACTED} b ${REDACTED} c`],
    [`KEY=${ANT_KEY},x_${ANT_KEY}`, `KEY=${REDACTED},x_${REDACTED}`],
  ])('redacts Anthropic key patterns: %s', (input, expected) => {
    expect(redactString(input)).toBe(expected);
  });

  test.each([
    [`Bearer%20${ANT_KEY}`, `Bearer%20${REDACTED}`],
    [`key%3D${ANT_KEY}`, `key%3D${REDACTED}`],
    [`Bearer${ANT_KEY}`, `Bearer${REDACTED}`],
    [`{"out":"line\\n${ANT_KEY}"}`, `{"out":"line\\n${REDACTED}"}`],
  ])('the key is redacted whatever precedes it: %s', (input, expected) => {
    expect(redactString(input)).toBe(expected);
  });

  test('no lookbehind: a word containing the prefix is over-redacted on purpose', () => {
    expect(redactString('task-ant-colony')).toBe(`ta${REDACTED}`);
  });

  test('leaves a bare prefix unchanged', () => {
    expect(redactString('sk-ant- alone')).toBe('sk-ant- alone');
  });

  test('is idempotent', () => {
    const once = redactString(`postgres://u:${PW}@h ${ANT_KEY}`);
    expect(redactString(once)).toBe(once);
  });
});

describe('redactUrl (URL/DSN keys)', () => {
  test('redacts userinfo and sensitive query parameters', () => {
    expect(
      redactUrl(`postgres://u:${PW}@h/db?sslmode=require&password=${PW}&application_name=api`),
    ).toBe(
      `postgres://u:${REDACTED}@h/db?sslmode=require&password=${REDACTED}&application_name=api`,
    );
    expect(redactUrl(`https://h/cb?access_token=${SECRET}#frag`)).toBe(
      `https://h/cb?access_token=${REDACTED}#frag`,
    );
    expect(redactUrl(`https://h/?a=1;api-key=${SECRET}`)).toBe(
      `https://h/?a=1;api-key=${REDACTED}`,
    );
  });

  test('redacts libpq / ODBC key-value DSNs', () => {
    expect(redactUrl(`host=db port=5432 user=app password=${PW} dbname=x`)).toBe(
      `host=db port=5432 user=app password=${REDACTED} dbname=x`,
    );
    expect(redactUrl(`Server=db;Uid=app;Pwd=${PW};`)).toBe(`Server=db;Uid=app;Pwd=${REDACTED};`);
  });

  test('derived parameter names are redacted too', () => {
    expect(redactUrl(`?password2=${PW}&user[password]=${PW}&page=2`)).toBe(
      `?password2=${REDACTED}&user[password]=${REDACTED}&page=2`,
    );
  });

  test('leaves harmless URLs unchanged', () => {
    const url = 'https://example.com/a?page=2&sort=name';
    expect(redactUrl(url)).toBe(url);
  });
});

describe('redactValue', () => {
  test('redacts sensitive keys of every documented shape, recursively', () => {
    const out = redactValue({
      headers: {
        'X-Api-Key': SECRET,
        'Proxy-Authorization': SECRET,
        Cookie: SECRET,
        'content-type': 'application/json',
      },
      env: { POSTGRES_PASSWORD: SECRET, 'API_KEY ': SECRET, API_PORT: '3001' },
      session: { tokenHash: SECRET, expiresAt: '2026-12-07' },
      list: [{ apiKey: SECRET }, { credentials: { user: 'x' } }],
    });
    expect(out).toEqual({
      headers: {
        'X-Api-Key': REDACTED,
        'Proxy-Authorization': REDACTED,
        Cookie: REDACTED,
        'content-type': 'application/json',
      },
      env: { POSTGRES_PASSWORD: REDACTED, 'API_KEY ': REDACTED, API_PORT: '3001' },
      session: REDACTED,
      list: [{ apiKey: REDACTED }, { credentials: REDACTED }],
    });
  });

  test('applies content redaction to every string, whatever its key', () => {
    const out = redactValue({
      msg: `using ${ANT_KEY}`,
      err: {
        message: `connect postgres://u:${PW}@h failed`,
        stack: `Error: connect postgres://u:${PW}@h failed\n    at x (y.ts:1:1)`,
      },
      notes: [`key=${ANT_KEY}`, 42, null, true],
    });
    expect(JSON.stringify(out)).not.toContain(PW);
    expect(JSON.stringify(out)).not.toContain(ANT_KEY);
    expect(out).toEqual({
      msg: `using ${REDACTED}`,
      err: {
        message: `connect postgres://u:${REDACTED}@h failed`,
        stack: `Error: connect postgres://u:${REDACTED}@h failed\n    at x (y.ts:1:1)`,
      },
      notes: [`key=${REDACTED}`, 42, null, true],
    });
  });

  test('URL keys get URL redaction; non-string URL values are traversed', () => {
    expect(
      redactValue({
        DATABASE_URL: `postgres://app:${PW}@db:5432/agent_studio`,
        sentryDsn: `https://h/1?token=${SECRET}`,
        callbackUrl: 'https://example.com/cb?state=abc',
        urls: { DATABASE_URL: `postgres://h/db?password=${PW}` },
      }),
    ).toEqual({
      DATABASE_URL: `postgres://app:${REDACTED}@db:5432/agent_studio`,
      sentryDsn: `https://h/1?token=${REDACTED}`,
      callbackUrl: 'https://example.com/cb?state=abc',
      urls: { DATABASE_URL: `postgres://h/db?password=${REDACTED}` },
    });
  });

  test('token usage counters stay visible; non-numeric `*tokens` values are redacted', () => {
    expect(
      redactValue({
        input_tokens: 1200,
        output_tokens: 0,
        cache_read_input_tokens: null,
        tokens_used: 5,
        usage: { inputTokens: 10, outputTokens: 20 },
        accessTokens: [SECRET],
        refresh_tokens: SECRET,
        tokens: { github: SECRET },
      }),
    ).toEqual({
      input_tokens: 1200,
      output_tokens: 0,
      cache_read_input_tokens: null,
      tokens_used: 5,
      usage: { inputTokens: 10, outputTokens: 20 },
      accessTokens: REDACTED,
      refresh_tokens: REDACTED,
      tokens: REDACTED,
    });
  });

  test('keeps a __proto__ key as an own property without polluting prototypes', () => {
    const input = JSON.parse(
      `{"__proto__":{"password":"${SECRET}","polluted":true,"note":"${ANT_KEY}"},"a":1}`,
    ) as Record<string, unknown>;
    const out = redactValue(input) as Record<string, unknown>;

    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(Object.keys(out)).toEqual(['__proto__', 'a']);
    expect(Object.getOwnPropertyDescriptor(out, '__proto__')?.value).toEqual({
      password: REDACTED,
      polluted: true,
      note: REDACTED,
    });
    expect((out as { polluted?: unknown }).polluted).toBeUndefined();
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined();
    expect(JSON.stringify(out)).toBe(
      `{"__proto__":{"password":"${REDACTED}","polluted":true,"note":"${REDACTED}"},"a":1}`,
    );
  });

  test('a sensitive __proto__-like nested key is still redacted', () => {
    const input = JSON.parse(`{"x":{"__proto__":{"apiKey":"${SECRET}"}}}`) as unknown;
    expect(JSON.stringify(redactValue(input))).not.toContain(SECRET);
  });

  test('does not mutate the input', () => {
    const input = { a: { password: SECRET, url: `postgres://u:${PW}@h` }, msg: ANT_KEY };
    const snapshot = structuredClone(input);
    redactValue(input);
    expect(input).toEqual(snapshot);
  });

  test('top-level strings and non-plain objects', () => {
    expect(redactValue(ANT_KEY)).toBe(REDACTED);
    const date = new Date(0);
    expect(redactValue(date)).toBe(date);
    expect(redactValue(7)).toBe(7);
  });

  test('value-dependent exceptions survive the derived-name rules', () => {
    const out = redactValue({
      input_tokens: 5,
      inputTokens2: 3,
      passwordTokens: 4,
      cookie_tokens: 1,
      commitHash: 'abc1234',
      commit_hash_2: 'abc1234',
      secretCommitHash: 'abc1234',
    });
    expect(out).toEqual({
      input_tokens: 5,
      inputTokens2: 3,
      passwordTokens: REDACTED,
      cookie_tokens: REDACTED,
      commitHash: 'abc1234',
      commit_hash_2: 'abc1234',
      secretCommitHash: REDACTED,
    });
  });

  test('keys longer than 256 characters are classified but never cached', () => {
    const long = `${'x'.repeat(251)}_${'k'.repeat(10)}_password`;
    const longPlain = `field_${'y'.repeat(300)}`;
    const edge = 'z'.repeat(256);
    expect(redactValue({ [long]: SECRET, [longPlain]: 'v', [edge]: 'v' })).toEqual({
      [long]: REDACTED,
      [longPlain]: 'v',
      [edge]: 'v',
    });
    expect(isKeyCached(long)).toBe(false);
    expect(isKeyCached(longPlain)).toBe(false);
    expect(isKeyCached(edge)).toBe(true);
  });

  test('handles many distinct keys (key cache eviction) consistently', () => {
    const input: Record<string, string> = {};
    for (let i = 0; i < 10_000; i++) input[`field_${i}`] = 'v';
    input.SESSION_SECRET = SECRET;
    const out = redactValue(input) as Record<string, string>;
    expect(out.SESSION_SECRET).toBe(REDACTED);
    expect(out.field_9999).toBe('v');
    expect(isSensitiveKey('field_1')).toBe(false);
  });
});

describe('redactValue depth limit (fail closed)', () => {
  function nest(levels: number, leaf: unknown): unknown {
    let value = leaf;
    for (let i = 0; i < levels; i += 1) value = { a: value };
    return value;
  }

  test('containers up to the limit are kept, deeper ones become [REDACTED]', () => {
    // root object = depth 0, so MAX_REDACT_DEPTH - 1 wrappers around { x } keep everything
    const kept = JSON.stringify(redactValue(nest(MAX_REDACT_DEPTH - 1, { x: 'v' })));
    expect(kept).toContain('"x":"v"');
    const cut = JSON.stringify(redactValue(nest(MAX_REDACT_DEPTH, { x: 'v' })));
    expect(cut).not.toContain('"x"');
    expect(cut).toContain(`"a":"${REDACTED}"`);
  });

  test('arrays count as levels too', () => {
    let value: unknown = [SECRET];
    for (let i = 0; i < MAX_REDACT_DEPTH + 5; i += 1) value = [value];
    expect(JSON.stringify(redactValue(value))).not.toContain(SECRET);
  });

  test('100k levels deep: no RangeError, nothing leaks', () => {
    const deep = nest(100_000, { note: SECRET, password: SECRET });
    let out: unknown;
    expect(() => (out = redactValue(deep))).not.toThrow();
    expect(JSON.stringify(out)).not.toContain(SECRET);
  });
});

describe('regex robustness (no catastrophic backtracking)', () => {
  const LIMIT_MS = 1000;

  test.each([
    ['many scheme-like words', 'a.'.repeat(100_000)],
    ['many "://" without "@"', 'x://u:p'.repeat(50_000)],
    ['long userinfo without "@"', `postgres://u:${'p'.repeat(200_000)}`],
    ['many "@" in one segment', `s://u:${'@'.repeat(200_000)}`],
    ['many sk-ant- prefixes', 'sk-ant-'.repeat(50_000)],
    ['many "://u:" with one "@" at the end', `${'a://u:p'.repeat(50_000)}@h`],
    ['many "://u:" each with "@"', 'a://u:p@h'.repeat(30_000)],
    ['many "://u:" separated by spaces', 'a://u:p '.repeat(50_000)],
    ['long run of "@" after one "://u:"', `a://u:${'@/'.repeat(100_000)}`],
  ])('redactString on %s finishes quickly', (_label, input) => {
    const start = performance.now();
    redactString(input);
    expect(performance.now() - start).toBeLessThan(LIMIT_MS);
  });

  test.each([
    ['long name without "="', `?${'a'.repeat(200_000)}`],
    ['many separators', '&a'.repeat(100_000)],
    ['many params', 'a=b&'.repeat(50_000)],
  ])('redactUrl on %s finishes quickly', (_label, input) => {
    const start = performance.now();
    redactUrl(input);
    expect(performance.now() - start).toBeLessThan(LIMIT_MS);
  });
});
