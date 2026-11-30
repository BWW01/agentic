import { describe, expect, test } from 'bun:test';
import { createLogger, redactLogLine } from '../src/logger.ts';
import { isSensitiveKey, REDACTED, redactString, redactUrl, redactValue } from '../src/redact.ts';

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
  test.each(['commitHash', 'merge_commit_hash', 'commit-hash', 'COMMIT_HASH'])(
    '%j stays visible',
    (key) => {
      expect(redactValue({ [key]: 'abc123' })).toEqual({ [key]: 'abc123' });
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

  // KNOWN GAP (tester finding 1): the `commithash` exemption is a suffix match, so a sensitive
  // word glued in front of it escapes redaction. Characterization of CURRENT behaviour; when
  // the exemption is tightened this test must be flipped to expect REDACTED.
  test.each(['secretcommithash', 'tokencommithash', 'passwordcommithash', 'apikey_commit_hash'])(
    'KNOWN GAP: %j is NOT redacted',
    (key) => {
      expect(redactValue({ [key]: FAKE })).toEqual({ [key]: FAKE });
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

  test('prefix inside a word is left alone (documented lookbehind deviation)', () => {
    expect(redactString('task-ant-colony')).toBe('task-ant-colony');
    expect(redactString('1sk-ant-fake')).toBe('1sk-ant-fake');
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

  // KNOWN GAP (tester finding 2): a raw `/`, `?` or `#` in the password stops the userinfo
  // match before `@`, so NOTHING is redacted (the developer handoff claims the part before
  // the `/` is redacted; in fact the whole URL stays intact). Characterization of CURRENT
  // behaviour; flip when fixed.
  test.each(['postgres://u:p/ss@h/d', 'postgres://u:p?x@h/d', 'postgres://u:p#x@h/d'])(
    'KNOWN GAP: raw delimiter in password leaves %j intact',
    (input) => {
      expect(redactString(input)).toBe(input);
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

  test('very deep nesting: redactValue throws, redactLogLine fails closed', () => {
    let deep: Record<string, unknown> = { password: FAKE };
    for (let i = 0; i < 100_000; i += 1) deep = { a: deep };
    expect(() => redactValue(deep)).toThrow(RangeError);
    // A JSON line nested that deeply cannot be parsed either way: no input echoes back.
    const line = `${'{"a":'.repeat(100_000)}"${FAKE}"${'}'.repeat(100_000)}\n`;
    const out = redactLogLine(line, 'svc');
    expect(out).not.toContain(FAKE);
    expect(JSON.parse(out)).toMatchObject({ level: 'error', name: 'svc' });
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
          commitHash: 'abc123',
        },
        `connect postgres://v:${FAKE}3@h`,
      );
    });
    const out = lines.join('');
    expect(out).not.toContain(FAKE);
    const parsed = JSON.parse(out) as Record<string, unknown>;
    expect(parsed.input_tokens).toBe(3);
    expect(parsed.commitHash).toBe('abc123');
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

describe('documented limitations of the key rule (advisory)', () => {
  // Outside the T1b spec list; characterization of CURRENT behaviour.
  test.each(['passphrase', 'bearer', 'auth', 'jwt', 'pass', 'pwd'])(
    'key %j is not treated as sensitive',
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );

  test.each(['apikey​', 'Ｋey', 'аpi_кey'])(
    'trailing zero-width / fullwidth / Cyrillic lookalike %j is not normalized',
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );
});
