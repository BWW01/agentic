import { describe, expect, test } from 'bun:test';
import { createLogger, redactLogLine } from '../src/logger.ts';
import { isSensitiveKey, REDACTED, redactValue } from '../src/redact.ts';

// Synthetic placeholder values only; never real secrets.
const SECRET = 'fake-secret-for-tests-000';

function memory() {
  const lines: string[] = [];
  return {
    lines,
    stream: { write: (msg: string) => void lines.push(msg) },
    records: () => lines.map((l) => JSON.parse(l) as Record<string, unknown>),
  };
}

describe('isSensitiveKey edge cases', () => {
  test.each(['_KEY', '_Secret', 'X_HASH', 'PASSWORD', 'AUTHORIZATION', 'Cookie', 'SET-COOKIE'])(
    '%s is sensitive',
    (key) => {
      expect(isSensitiveKey(key)).toBe(true);
    },
  );

  // Since T1b the key is normalized (no `-`, `_`, `.`, whitespace) and matched by suffix,
  // so `passwords`, `x-cookie`, `cookies`, `key_`, `secret`, `setcookie` are now sensitive.
  test.each(['passwords', 'x-cookie', 'cookies', 'key_', 'secret', 'setcookie'])(
    '%s is sensitive since T1b',
    (key) => {
      expect(isSensitiveKey(key)).toBe(true);
    },
  );

  test.each(['', 'hash_value', 'key_id', 'secret.name', 'cookie_name'])(
    '"%s" is not sensitive',
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );

  test('accented keys do not throw and are not sensitive', () => {
    expect(isSensitiveKey('jelszó')).toBe(false);
    expect(isSensitiveKey('JELSZÓ_KEY')).toBe(true);
  });
});

describe('redactValue edge cases', () => {
  test('deeply nested arrays of arrays of objects', () => {
    const out = redactValue({ a: [[{ b: [{ MASTER_KEY: SECRET, ok: 1 }] }]] });
    expect(out).toEqual({ a: [[{ b: [{ MASTER_KEY: REDACTED, ok: 1 }] }]] });
  });

  test('redacts non-string sensitive values (objects, numbers, null, arrays)', () => {
    const out = redactValue({
      password: { nested: SECRET },
      API_KEY: 12345,
      x_secret: null,
      cookie: [SECRET],
      y_hash: undefined,
    });
    expect(out).toEqual({
      password: REDACTED,
      API_KEY: REDACTED,
      x_secret: REDACTED,
      cookie: REDACTED,
      y_hash: REDACTED,
    });
  });

  test('same object referenced twice (not circular) is redacted in both places', () => {
    const shared = { password: SECRET };
    const out = redactValue({ a: shared, b: shared });
    expect(out).toEqual({ a: { password: REDACTED }, b: { password: REDACTED } });
  });

  test('circular reference through an array', () => {
    const arr: unknown[] = [];
    arr.push({ password: SECRET, arr });
    expect(JSON.stringify(redactValue(arr))).not.toContain(SECRET);
  });

  test('empty containers and null-prototype objects', () => {
    expect(redactValue({})).toEqual({});
    expect(redactValue([])).toEqual([]);
    const bare = Object.assign(Object.create(null) as object, { password: SECRET, k: 'v' });
    expect(redactValue(bare)).toEqual({ password: REDACTED, k: 'v' });
  });

  test('long strings and accented / unicode values pass through unchanged', () => {
    const long = 'á'.repeat(100_000);
    const out = redactValue({ text: long, név: 'Árvíztűrő tükörfúrógép 🙂' }) as Record<
      string,
      string
    >;
    expect(out.text).toBe(long);
    expect(out['név']).toBe('Árvíztűrő tükörfúrógép 🙂');
  });
});

describe('redactLogLine edge cases', () => {
  test.each([
    ['empty string', ''],
    ['newline only', '\n'],
    ['truncated JSON', `{"password":"${SECRET}"`],
    ['plain text with secret', `password=${SECRET}\n`],
    ['two JSON docs', `{"a":1}{"password":"${SECRET}"}\n`],
  ])('fails closed on %s and never echoes the input', (_label, line) => {
    const out = redactLogLine(line);
    expect(out).not.toContain(SECRET);
    expect(out.endsWith('\n')).toBe(true);
    expect(JSON.parse(out)).toMatchObject({ level: 'error' });
  });

  test('JSON scalar and array lines are handled', () => {
    expect(redactLogLine('null\n')).toBe('null\n');
    expect(redactLogLine(`[{"password":"${SECRET}"}]`)).toBe(`[{"password":"${REDACTED}"}]`);
  });

  test('does not add a newline when the input had none', () => {
    expect(redactLogLine('{"a":1}')).toBe('{"a":1}');
  });

  test('a __proto__ key in the JSON line does not pollute or leak', () => {
    const out = redactLogLine(`{"__proto__":{"password":"${SECRET}"},"x":1}\n`);
    expect(out).not.toContain(SECRET);
    expect(({} as Record<string, unknown>).password).toBeUndefined();
  });

  test('a __proto__ key in the JSON line is kept, not silently dropped', () => {
    expect(redactLogLine('{"__proto__":{"x":1},"a":1}\n')).toBe('{"__proto__":{"x":1},"a":1}\n');
  });

  test('the fail-closed line carries name and time but nothing from the input', () => {
    const before = Date.now();
    const out = redactLogLine(`{"password":"${SECRET}","name":"evil"`, 'api');
    expect(out).not.toContain(SECRET);
    expect(out).not.toContain('evil');
    const record = JSON.parse(out) as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(['level', 'msg', 'name', 'time']);
    expect(record).toMatchObject({ level: 'error', name: 'api' });
    expect(Date.parse(String(record.time))).toBeGreaterThanOrEqual(before - 1000);
  });

  test('the fail-closed line omits name when none is given', () => {
    const record = JSON.parse(redactLogLine('{')) as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(['level', 'msg', 'time']);
  });
});

describe('createLogger redaction edge cases', () => {
  test('nested child loggers accumulate bindings, all redacted', () => {
    const mem = memory();
    const log = createLogger('svc', { level: 'info', destination: mem.stream });
    log
      .child({ SESSION_SECRET: SECRET, a: 1 })
      .child({ nested: { Authorization: SECRET }, list: [{ x_key: SECRET }] })
      .info('hi');
    expect(mem.lines[0]).not.toContain(SECRET);
    expect(mem.records()[0]).toMatchObject({
      SESSION_SECRET: REDACTED,
      a: 1,
      nested: { Authorization: REDACTED },
      list: [{ x_key: REDACTED }],
    });
  });

  test('call-site fields override child bindings and are redacted', () => {
    const mem = memory();
    const log = createLogger('svc', { level: 'info', destination: mem.stream });
    log.child({ requestId: 'r' }).info({ PASSWORD: SECRET, requestId: 'r2' }, 'm');
    expect(mem.lines[0]).not.toContain(SECRET);
    expect(mem.records()[0]).toMatchObject({ PASSWORD: REDACTED, requestId: 'r2' });
  });

  test('array as log object payload and arrays of secrets', () => {
    const mem = memory();
    const log = createLogger('svc', { level: 'info', destination: mem.stream });
    log.info({ items: [{ password: SECRET }, { ok: true }], tokens: [SECRET] }, 'arr');
    expect((mem.records()[0] as { items: unknown[] }).items).toEqual([
      { password: REDACTED },
      { ok: true },
    ]);
  });

  test('error with nested secret in cause-like own property and array', () => {
    const mem = memory();
    const log = createLogger('svc', { level: 'info', destination: mem.stream });
    const err = Object.assign(new Error('boom'), {
      request: { headers: [{ 'Set-Cookie': SECRET }] },
      API_KEY: SECRET,
    });
    log.error({ err }, 'failed');
    expect(mem.lines[0]).not.toContain(SECRET);
  });

  test('err.message and err.stack get content-based redaction', () => {
    const mem = memory();
    const log = createLogger('svc', { level: 'info', destination: mem.stream });
    const err = new Error('connect postgres://app:fake-pw-000@db/x failed, key sk-ant-fake-000');
    log.error({ err, DATABASE_URL: 'postgres://h/db?password=fake-pw-000' }, 'db down');
    const raw = mem.lines[0] ?? '';
    expect(raw).not.toContain('fake-pw-000');
    expect(raw).not.toContain('sk-ant-fake-000');
    const record = mem.records()[0] as { err: { message: string; stack: string } };
    expect(record.err.message).toBe(
      `connect postgres://app:${REDACTED}@db/x failed, key ${REDACTED}`,
    );
    expect(record.err.stack).toContain(`postgres://app:${REDACTED}@db/x`);
  });

  test('circular object in a log call does not throw or leak', () => {
    const mem = memory();
    const log = createLogger('svc', { level: 'info', destination: mem.stream });
    const obj: Record<string, unknown> = { password: SECRET };
    obj.self = obj;
    expect(() => log.info({ obj }, 'circ')).not.toThrow();
    expect(mem.lines.join('')).not.toContain(SECRET);
  });

  test('accented messages and a very long message are logged intact, one line each', () => {
    const mem = memory();
    const log = createLogger('svc', { level: 'info', destination: mem.stream });
    const long = 'ő'.repeat(50_000);
    log.info('Árvíztűrő tükörfúrógép');
    log.info(long);
    expect(mem.lines).toHaveLength(2);
    expect(mem.records()[0]?.msg).toBe('Árvíztűrő tükörfúrógép');
    expect(mem.records()[1]?.msg).toBe(long);
  });

  test('level silent writes nothing', () => {
    const mem = memory();
    createLogger('svc', { level: 'silent', destination: mem.stream }).error('x');
    expect(mem.lines).toHaveLength(0);
  });

  test('LOG_LEVEL=silent is accepted as default level', () => {
    const original = process.env.LOG_LEVEL;
    process.env.LOG_LEVEL = 'silent';
    try {
      expect(createLogger('svc', { destination: memory().stream }).level).toBe('silent');
    } finally {
      if (original === undefined) delete process.env.LOG_LEVEL;
      else process.env.LOG_LEVEL = original;
    }
  });
});

describe('remaining limitations (characterization)', () => {
  test('camelCase keys and secrets in message text are redacted since T1b', () => {
    const mem = memory();
    const log = createLogger('svc', { level: 'info', destination: mem.stream });
    log.info({ apiKey: SECRET }, 'key sk-ant-fake-000 for postgres://u:fake-pw-000@h/db');
    expect(mem.lines[0]).not.toContain('sk-ant-fake-000');
    expect(mem.lines[0]).not.toContain('fake-pw-000');
    expect(mem.records()[0]).toMatchObject({
      apiKey: REDACTED,
      msg: `key ${REDACTED} for postgres://u:${REDACTED}@h/db`,
    });
  });

  test('free-form secrets in message text without a known pattern are NOT redacted (documented)', () => {
    const mem = memory();
    const log = createLogger('svc', { level: 'info', destination: mem.stream });
    log.info(`token ${SECRET}`);
    // Only URL userinfo and `sk-ant-` keys are recognized in strings; never interpolate
    // other secrets into messages. If content rules are extended, update this test.
    expect(mem.records()[0]).toMatchObject({ msg: `token ${SECRET}` });
  });
});
