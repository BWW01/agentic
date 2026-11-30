import { describe, expect, test } from 'bun:test';
import { createLogger, redactLogLine } from '../src/logger.ts';
import {
  isSensitiveKey,
  MAX_REDACT_DEPTH,
  REDACTED,
  redactString,
  redactUrl,
  redactValue,
} from '../src/redact.ts';

// Obviously fake placeholder values only; never real secrets.
const FAKE = 'fake-pw-000';

function logLines(fn: (log: ReturnType<typeof createLogger>) => void): string[] {
  const lines: string[] = [];
  const log = createLogger('svc', {
    destination: { write: (s: string) => void lines.push(s) } as unknown as NodeJS.WritableStream,
  });
  fn(log);
  return lines;
}

describe('T1 security leak list: every item is now redacted', () => {
  test.each([
    'POSTGRES_PASSWORD',
    'db_password',
    'token',
    'access_token',
    'secret',
    'cookies',
    'proxy-authorization',
    'x-api-key',
    'apiKey',
    'API_KEY ',
    'apiKeys',
    'private_key',
    'client_secret',
    'x-auth-token',
    'set-cookie',
  ])('key %j', (key) => {
    expect(redactValue({ [key]: FAKE })).toEqual({ [key]: REDACTED });
  });

  test('DATABASE_URL with password', () => {
    expect(redactValue({ DATABASE_URL: `postgres://app:${FAKE}@db:5432/x` })).toEqual({
      DATABASE_URL: `postgres://app:${REDACTED}@db:5432/x`,
    });
  });

  test('nested in arrays and objects, and through the logger line', () => {
    const line = JSON.stringify({ a: [{ b: { 'API_KEY ': FAKE } }], msg: 'x' });
    expect(redactLogLine(line)).not.toContain(FAKE);
  });
});

describe('key separators and exotic characters', () => {
  test.each([
    'api__--..key',
    'api key',
    'api\tkey',
    'api key', // NBSP is matched by \s
    'api key', // em space
    'api​key', // zero width space in the middle: suffix `key` still matches
    'api:key',
    'api/key',
    'API.KEY',
    'ΑPI_KEY', // Greek capital alpha lookalike in the prefix
    'x_api_key_',
    'DB.Pass-Word',
  ])('sensitive %j', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  test('empty key is not sensitive and does not throw', () => {
    expect(isSensitiveKey('')).toBe(false);
    expect(redactValue({ '': 1 })).toEqual({ '': 1 });
  });
});

describe('commithash exception', () => {
  test.each(['commitHash', 'merge_commit_hash', 'commit-hash', 'COMMIT_HASH', 'mergeCommitHash'])(
    '%j stays visible when the value is a git hash',
    (key) => {
      expect(redactValue({ [key]: 'abc1234' })).toEqual({ [key]: 'abc1234' });
      const full = '0123456789abcdef0123456789abcdef01234567';
      expect(redactValue({ [key]: full })).toEqual({ [key]: full });
    },
  );

  test.each([
    ['too short', 'abc123'],
    ['not hex', FAKE],
    ['too long', 'a'.repeat(65)],
    ['number', 1234567],
    ['object', { sha: 'abc1234' }],
  ])('commitHash with a %s value is redacted', (_label, value) => {
    expect(redactValue({ commitHash: value })).toEqual({ commitHash: REDACTED });
  });

  test.each(['headCommitHash', 'base_commit_hash', 'commitHashes'])(
    '%j is not on the exact exception list and is redacted',
    (key) => {
      expect(redactValue({ [key]: 'abc1234' })).toEqual({ [key]: REDACTED });
    },
  );

  test.each([
    'tokenhash',
    'token_hash',
    'passwordHash',
    'hash',
    'commitTokenHash',
    'commit_secret_hash',
  ])('%j is still redacted', (key) => {
    expect(redactValue({ [key]: 'abc123' })).toEqual({ [key]: REDACTED });
  });

  // Fixed tester finding 1 (T1b round 2): the exemption is an exact key list, not a suffix.
  test.each(['secretcommithash', 'tokencommithash', 'passwordcommithash', 'apikey_commit_hash'])(
    '%j is redacted, even with a git-hash-like value',
    (key) => {
      expect(redactValue({ [key]: FAKE })).toEqual({ [key]: REDACTED });
      expect(redactValue({ [key]: 'abc1234' })).toEqual({ [key]: REDACTED });
    },
  );
});

describe('tokens value-dependent rule', () => {
  test.each([
    ['input_tokens', 5],
    ['output_tokens', 0],
    ['cache_read_input_tokens', 12],
    ['usage.inputTokens', 1],
    ['tokens', 7],
    ['tokens', null],
    ['tokens', true],
    ['tokens', 10n],
  ] as const)('%s=%p kept', (key, value) => {
    expect(redactValue({ [key]: value })).toEqual({ [key]: value });
  });

  test.each([
    ['tokens', 'ghp_fake'],
    ['tokens', ['a', 'b']],
    ['tokens', { github: 'x' }],
    ['tokens', { input: 1 }],
    ['tokens', []],
    ['tokens', undefined],
    ['input_tokens', '5'],
    ['refresh_tokens', FAKE],
    ['accessTokens', [FAKE]],
  ] as const)('%s=%j redacted', (key, value) => {
    const out = redactValue({ [key]: value }) as Record<string, unknown>;
    expect(out[key]).toBe(REDACTED);
  });

  test('tokens_used with any value is a plain key', () => {
    expect(redactValue({ tokens_used: 'n/a' })).toEqual({ tokens_used: 'n/a' });
  });

  test('a secret-suffixed key beats the tokens rule', () => {
    expect(redactValue({ token: 5 })).toEqual({ token: REDACTED });
  });
});

describe('sk-ant- variants', () => {
  test.each([
    ['sk-ant-fake-1', REDACTED],
    ['"sk-ant-fake-1"', `"${REDACTED}"`],
    ["'sk-ant-fake-1'", `'${REDACTED}'`],
    ['key=sk-ant-fake-1\nnext', `key=${REDACTED}\nnext`],
    ['line1\nsk-ant-fake-2\nline3', `line1\n${REDACTED}\nline3`],
    ['\\"sk-ant-fake-4\\"', `\\"${REDACTED}\\"`],
    ['Bearer sk-ant-oat01-fake_ab-cd', `Bearer ${REDACTED}`],
    ['a sk-ant-x and sk-ant-y', `a ${REDACTED} and ${REDACTED}`],
    ['-sk-ant-fake', `-${REDACTED}`],
    ['_sk-ant-fake', `_${REDACTED}`],
  ])('%j', (input, expected) => {
    expect(redactString(input)).toBe(expected);
  });

  test('prefix glued to a preceding letter or digit is redacted too (no lookbehind)', () => {
    expect(redactString('1sk-ant-fake')).toBe(`1${REDACTED}`);
  });

  test('a bare prefix without key body is not changed', () => {
    expect(redactString('sk-ant-')).toBe('sk-ant-');
  });

  test('JSON-escaped and double-encoded JSON are redacted', () => {
    const once = JSON.stringify({ a: 'sk-ant-fake-3' });
    const twice = JSON.stringify(once);
    expect(redactString(once)).not.toContain('fake-3');
    expect(redactString(twice)).not.toContain('fake-3');
  });

  test('through the logger: msg, binding, err.message and err.stack', () => {
    const lines = logLines((log) => {
      const err = new Error('boom sk-ant-fake-9');
      log.child({ ctx: 'sk-ant-fake-8' }).error({ err }, 'msg sk-ant-fake-7');
    });
    const out = lines.join('');
    for (const n of ['fake-7', 'fake-8', 'fake-9']) expect(out).not.toContain(n);
  });
});

describe('URL variants', () => {
  test.each([
    ['postgres://u:p@[::1]:5432/db', `postgres://u:${REDACTED}@[::1]:5432/db`],
    ['postgres://u:p@ss@h/d', `postgres://u:${REDACTED}@h/d`],
    ['postgres://u:p%40ss@h/d', `postgres://u:${REDACTED}@h/d`],
    ['postgres://u:p:q@h/d', `postgres://u:${REDACTED}@h/d`],
    ['postgres://u:@h/d', `postgres://u:${REDACTED}@h/d`],
    ['redis://:p@h:6379', `redis://:${REDACTED}@h:6379`],
    ['postgresql+asyncpg://u:p@h/d', `postgresql+asyncpg://u:${REDACTED}@h/d`],
    ['git+ssh://git:tok@gh.com/x', `git+ssh://git:${REDACTED}@gh.com/x`],
    ['POSTGRES://u:p@h', `POSTGRES://u:${REDACTED}@h`],
    [
      'a postgres://u:p1@h/d and mysql://v:p2@h2/d',
      `a postgres://u:${REDACTED}@h/d and mysql://v:${REDACTED}@h2/d`,
    ],
    ['"postgres://u:p@h"', `"postgres://u:${REDACTED}@h"`],
    ['postgres://u:p@h,postgres://v:q@h', `postgres://u:${REDACTED}@h,postgres://v:${REDACTED}@h`],
  ])('%j', (input, expected) => {
    expect(redactString(input)).toBe(expected);
  });

  test.each([
    'postgres://u@h/d', // user only, no password
    'postgres://[::1]:5432/db',
    'postgres://h:5432/db',
    'https://example.com/a@b',
    '//u:p@h', // no scheme separator
  ])('unchanged: %j', (input) => {
    expect(redactString(input)).toBe(input);
  });

  test('two URLs in one string never leak either password', () => {
    const out = redactString(`http://a:${FAKE}1@x http://b:${FAKE}2@y`);
    expect(out).not.toContain(FAKE);
  });

  test.each([
    ['postgres://h/d?password=p&x=1', `postgres://h/d?password=${REDACTED}&x=1`],
    ['host=h password=p dbname=d', `host=h password=${REDACTED} dbname=d`],
    ['Server=h;Pwd=p;Uid=u', `Server=h;Pwd=${REDACTED};Uid=u`],
    ['?access_token=t', `?access_token=${REDACTED}`],
    ['?PASSWORD=zz', `?PASSWORD=${REDACTED}`],
    ['?apiKey=zz&b=1', `?apiKey=${REDACTED}&b=1`],
  ])('redactUrl params %j', (input, expected) => {
    expect(redactUrl(input)).toBe(expected);
  });

  test('url-like keys: dsn, connectionString, *_uri', () => {
    const v = `postgres://u:${FAKE}@h/d`;
    const out = redactValue({ sentry_dsn: v, connectionString: v, redis_uri: v }) as Record<
      string,
      string
    >;
    for (const s of Object.values(out)) expect(s).toBe(`postgres://u:${REDACTED}@h/d`);
  });

  // Fixed tester finding 2 (T1b round 2): a raw `/`, `?` or `#` in the password fails closed,
  // everything up to the last `@` of the run is redacted.
  test.each(['postgres://u:p/ss@h/d', 'postgres://u:p?x@h/d', 'postgres://u:p#x@h/d'])(
    'raw delimiter in password is redacted: %j',
    (input) => {
      expect(redactString(input)).toBe(`postgres://u:${REDACTED}@h/d`);
    },
  );
});

describe('prototype safety and shape', () => {
  test('__proto__ is kept as own property, redacted by content, prototype untouched', () => {
    const input = JSON.parse(`{"__proto__":{"polluted":1,"password":"${FAKE}"},"a":1}`) as unknown;
    const out = redactValue(input) as Record<string, unknown>;
    expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(out)).toContain('__proto__');
    expect(Object.getOwnPropertyDescriptor(out, '__proto__')?.value).toEqual({
      polluted: 1,
      password: REDACTED,
    });
  });

  test('constructor / prototype keys behave as plain keys', () => {
    expect(redactValue({ constructor: 1, prototype: 2, toString: 3 })).toEqual({
      constructor: 1,
      prototype: 2,
      toString: 3,
    });
  });

  test('input is not mutated', () => {
    const input = { password: FAKE, nested: { url: `http://u:${FAKE}@h` } };
    const copy = structuredClone(input);
    redactValue(input);
    expect(input).toEqual(copy);
  });

  test('null, undefined, numbers and empty containers pass through', () => {
    expect(redactValue(null)).toBeNull();
    expect(redactValue(undefined)).toBeUndefined();
    expect(redactValue(0)).toBe(0);
    expect(redactValue([])).toEqual([]);
    expect(redactValue({})).toEqual({});
    expect(redactValue('')).toBe('');
  });

  test('accented and long strings survive unchanged', () => {
    const s = 'árvíztűrő tükörfúrógép '.repeat(5000);
    expect(redactString(s)).toBe(s);
  });

  test('circular structure terminates', () => {
    const a: Record<string, unknown> = { password: FAKE };
    a.self = a;
    expect(JSON.stringify(redactValue(a))).not.toContain(FAKE);
  });
});

describe('key classification cache is bounded and stays correct', () => {
  test('more than 4096 distinct keys do not change classification', () => {
    for (let i = 0; i < 12_000; i += 1) redactValue({ [`k_${i}`]: i });
    expect(redactValue({ password: FAKE, input_tokens: 3, k_0: 1, apiKey: FAKE })).toEqual({
      password: REDACTED,
      input_tokens: 3,
      k_0: 1,
      apiKey: REDACTED,
    });
  });

  test('a flood of unique sensitive keys is all redacted and fast', () => {
    const obj: Record<string, string> = {};
    for (let i = 0; i < 50_000; i += 1) obj[`user${i}_password`] = FAKE;
    const t = performance.now();
    const out = redactValue(obj) as Record<string, string>;
    expect(performance.now() - t).toBeLessThan(2000);
    expect(Object.values(out).every((v) => v === REDACTED)).toBe(true);
  });
});

describe('extreme shapes', () => {
  test('very wide object (300k keys) stays redacted and fast', () => {
    const wide: Record<string, string> = {};
    for (let i = 0; i < 300_000; i += 1) wide[`k${i}`] = `postgres://u:${FAKE}@h`;
    const t = performance.now();
    const out = JSON.stringify(redactValue(wide));
    expect(performance.now() - t).toBeLessThan(5000);
    expect(out).not.toContain(FAKE);
  });

  test('very deep nesting: redactValue cuts the subtree, redactLogLine fails closed', () => {
    let deep: Record<string, unknown> = { note: FAKE };
    for (let i = 0; i < 100_000; i += 1) deep = { a: deep };
    let cut: unknown;
    expect(() => (cut = redactValue(deep))).not.toThrow();
    expect(JSON.stringify(cut)).not.toContain(FAKE);
    expect(JSON.stringify(cut)).toContain(REDACTED);
    // A very deep JSON line is either cut at MAX_REDACT_DEPTH or (if the parser gives up)
    // replaced by the fail-closed line; in both cases nothing below the limit echoes back.
    const line = `${'{"a":'.repeat(100_000)}"${FAKE}"${'}'.repeat(100_000)}\n`;
    const out = redactLogLine(line, 'svc');
    expect(out).not.toContain(FAKE);
    expect(out.length).toBeLessThan(2000);
    expect(() => JSON.parse(out) as unknown).not.toThrow();
  });

  test('the logger survives a very deep object without leaking', () => {
    const lines = logLines((log) => {
      let deep: Record<string, unknown> = { password: FAKE };
      for (let i = 0; i < 100_000; i += 1) deep = { a: deep };
      log.info(deep, 'deep');
    });
    expect(lines.join('')).not.toContain(FAKE);
  });
});

describe('logger end to end', () => {
  test('keys, URLs, tokens and counters in one line', () => {
    const lines = logLines((log) => {
      log.info(
        {
          DATABASE_URL: `postgres://u:${FAKE}@h/d?password=${FAKE}2`,
          apiKey: FAKE,
          input_tokens: 3,
          tokens: [FAKE],
          commitHash: 'abc1234',
        },
        `connect postgres://v:${FAKE}3@h`,
      );
    });
    const out = lines.join('');
    expect(out).not.toContain(FAKE);
    const parsed = JSON.parse(out) as Record<string, unknown>;
    expect(parsed.input_tokens).toBe(3);
    expect(parsed.commitHash).toBe('abc1234');
    expect(parsed.apiKey).toBe(REDACTED);
  });

  test('fail-closed line has only level, time, name, msg', () => {
    const out = JSON.parse(redactLogLine(`{"password":"${FAKE}"`, 'svc')) as Record<string, string>;
    expect(Object.keys(out).sort()).toEqual(['level', 'msg', 'name', 'time']);
    expect(Number.isNaN(Date.parse(out.time as string))).toBe(false);
  });

  test('fail-closed line redacts a secret-looking logger name', () => {
    const out = redactLogLine('{bad', 'svc sk-ant-fake-name');
    expect(out).not.toContain('fake-name');
  });
});

describe('key rule after T1b round 2 (tester advisories)', () => {
  test.each([
    'passphrase',
    'KEY_PASSPHRASE',
    'bearer',
    'jwt',
    'idJwt',
    'pwd',
    'DB_PWD',
    'pass',
    'PASS',
    'db_pass',
    'dbPass',
    'SMTP_PASS',
    'pass ',
    'auth',
    'basicAuth',
    'proxy-auth',
    'HTTP_AUTH',
  ])('key %j is sensitive', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  test.each([
    'bypass',
    'BYPASS',
    'compass',
    'passive',
    'passCount',
    'oauth',
    'OAuth',
    'authMode',
    'auth_mode',
    'authMethod',
    'author',
  ])('key %j is not sensitive (glued word or different last word)', (key) => {
    expect(isSensitiveKey(key)).toBe(false);
  });

  test.each(['apikey\u200b', 'api\u200dkey', '\ufeffpassword', 'Ｋey', 'ＡＰＩ＿ＫＥＹ'])(
    'zero-width / format / fullwidth key %j is normalized and sensitive',
    (key) => {
      expect(isSensitiveKey(key)).toBe(true);
    },
  );

  // Documented limitation: no homoglyph table; a Cyrillic look-alike is a different word.
  test('Cyrillic look-alike key is NOT normalized (documented limitation)', () => {
    expect(isSensitiveKey('аpi_кey')).toBe(false);
  });
});

describe('T1b round 2: new rules do not open gaps', () => {
  test.each([
    ['postgres://u:p/ss@h/d', `postgres://u:${REDACTED}@h/d`],
    ['postgres://u:p@s/s@h/d', `postgres://u:${REDACTED}@h/d`],
    ['x://a:b@c://d:e@f', `x://a:${REDACTED}@c://d:${REDACTED}@f`],
    [
      'postgres://u:p@h/d\npostgres://v:q@h',
      `postgres://u:${REDACTED}@h/d\npostgres://v:${REDACTED}@h`,
    ],
    ['a://u:p@h,b://v:q@h2', `a://u:${REDACTED}@h,b://v:${REDACTED}@h2`],
    ['http://a:1/x,http://u:p@h/d', `http://a:1/x,http://u:${REDACTED}@h/d`],
    ['http://h:80/x http://u:p@h', `http://h:80/x http://u:${REDACTED}@h`],
    ['ws://u:p\u200b@h', `ws://u:${REDACTED}@h`],
  ])('userinfo scanner %j', (input, expected) => {
    expect(redactString(input)).toBe(expected);
  });

  test.each([
    'http://localhost:3001/health',
    'http://u:',
    'https://x.com:443/path https://y.com/z@w',
    'see http://host:8080/a and mail me a@b.c',
  ])('scanner leaves %j alone', (input) => {
    expect(redactString(input)).toBe(input);
  });

  // Documented over-redaction (fail closed): an `@` in the path/query eats the host.
  test('over-redaction: @ in query swallows host (documented)', () => {
    expect(redactString('https://u:p@h/x?mail=a@b')).toBe(`https://u:${REDACTED}@b`);
    expect(redactString('ssh://host:22/repo@main')).toBe(`ssh://host:${REDACTED}@main`);
  });

  // Documented residual gaps: whitespace or a raw `://` inside the password.
  test('residual gap: whitespace / raw :// in password (documented)', () => {
    expect(redactString('http://u:pa ss@h')).toBe('http://u:pa ss@h');
    expect(redactString('http://u:p://x@h')).toBe('http://u:p://x@h');
  });

  test.each([
    ['abc1234', true],
    ['ABCDEF1', true],
    ['0'.repeat(64), true],
    ['abc123', false],
    ['0'.repeat(65), false],
    ['abc1234\n', false],
    [' abc1234', false],
    ['gggggggg', false],
    [null, false],
    [1234567, false],
  ])('commitHash value %j kept=%p', (value, kept) => {
    expect(redactValue({ commitHash: value })).toEqual({ commitHash: kept ? value : REDACTED });
  });

  test('merge_commit_hash kept, head_commit_hash redacted', () => {
    expect(redactValue({ merge_commit_hash: 'abc1234', head_commit_hash: 'abc1234' })).toEqual({
      merge_commit_hash: 'abc1234',
      head_commit_hash: REDACTED,
    });
  });

  test.each([
    'hashes',
    'commitHashes',
    'passwordHashes',
    'Bearer',
    'PWD',
    'ＰＡＳＳ',
    'db\u200b_pass',
    'dbPass_',
    'pass-',
    'mAuth',
    'oAuth',
  ])('sensitive %j', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  test.each(['authz', 'author_', 'OAUTH', 'session_id'])(
    'not sensitive (characterization) %j',
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );

  test('known residual: SMTPPASS (all caps, no separator) is not sensitive', () => {
    expect(isSensitiveKey('SMTPPASS')).toBe(false);
  });

  test('pass / auth query parameters in URLs are redacted', () => {
    expect(redactUrl('?pass=z&auth=y&bypass=ok')).toBe(
      `?pass=${REDACTED}&auth=${REDACTED}&bypass=ok`,
    );
  });
});

describe('T1b round 2: depth limit', () => {
  function nest(n: number, leaf: unknown): unknown {
    let o = leaf;
    for (let i = 0; i < n; i += 1) o = { a: o };
    return o;
  }
  function nestArr(n: number, leaf: unknown): unknown {
    let o = leaf;
    for (let i = 0; i < n; i += 1) o = [o];
    return o;
  }

  test('an object leaf below MAX_REDACT_DEPTH is cut, never passed through', () => {
    for (const n of [MAX_REDACT_DEPTH - 1, MAX_REDACT_DEPTH, MAX_REDACT_DEPTH + 1, 500]) {
      const out = JSON.stringify(redactValue(nest(n, { note: FAKE, apiKey: FAKE })));
      if (n >= MAX_REDACT_DEPTH) expect(out).not.toContain(FAKE);
      expect(out).not.toContain('"apiKey":"fake');
    }
  });

  test('arrays are cut at the limit too, including sk-ant- strings inside', () => {
    const out = JSON.stringify(redactValue(nestArr(70, 'sk-ant-fake-1')));
    expect(out).not.toContain('fake-1');
    expect(
      JSON.stringify(redactValue(nestArr(MAX_REDACT_DEPTH + 5, ['sk-ant-fake-2']))),
    ).not.toContain('fake-2');
  });

  test('shallow data is unaffected', () => {
    expect(redactValue(nest(10, 'plain'))).toEqual(nest(10, 'plain'));
  });
});

describe('T1b round 2: linear running time', () => {
  const N = 300_000;
  const cases: Array<[string, string]> = [
    ['schemes without colon', '://a'.repeat(N)],
    ['userinfo colon without @', '://a:b'.repeat(N)],
    ['many userinfo candidates', '://a:b@'.repeat(N)],
    ['far next scheme', `://a:${'x'.repeat(N)}${'://a:'.repeat(N)}`],
    ['colon run', `://${'a:'.repeat(N)}`],
    ['candidates split by spaces', '://a: '.repeat(N)],
    ['@ run', `://a:${'@'.repeat(N)}`],
    ['bare schemes', '://'.repeat(N)],
    ['comma joined list', 'x://a:b,'.repeat(N / 8)],
  ];
  test.each(cases)('redactString %s', (_label, input) => {
    const t = performance.now();
    redactString(input);
    expect(performance.now() - t).toBeLessThan(1500);
  });

  test.each([
    ['PASS'.repeat(N)],
    [`${'pass_'.repeat(N)}pass`],
    [`${'a'.repeat(N)}pass`],
    [`pass${'\u200b'.repeat(N)}`],
    [`${'é'.repeat(N)}Auth`],
    [`key${'1'.repeat(N)}`],
    [`${'1]'.repeat(N)}x`],
    [`${'passwor'.repeat(N)}`],
    [`${'hex'.repeat(N)}`],
  ])('isSensitiveKey on a pathological key', (key) => {
    const t = performance.now();
    isSensitiveKey(key);
    expect(performance.now() - t).toBeLessThan(1500);
  });

  test('200k unique non-ASCII keys stay fast', () => {
    const o: Record<string, string> = {};
    for (let i = 0; i < 200_000; i += 1) o[`é_k${i}`] = 'x';
    const t = performance.now();
    redactValue(o);
    expect(performance.now() - t).toBeLessThan(3000);
  });
});
