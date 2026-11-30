import { afterEach, describe, expect, test } from 'bun:test';
import { createLogger, redactLogArgs, redactLogLine } from '../src/logger.ts';
import type { Logger } from '../src/logger.ts';
import { isSensitiveKey, REDACTED, redactValue } from '../src/redact.ts';

/** Collects log lines in memory; pino writes synchronously to a plain `write` stream. */
function memoryStream() {
  const lines: string[] = [];
  return {
    lines,
    stream: { write: (msg: string) => void lines.push(msg) },
    records: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

// Synthetic placeholder values only; never real secrets.
const SECRET = 'synthetic-secret-value-123';

describe('isSensitiveKey', () => {
  test.each([
    'password',
    'Password',
    'authorization',
    'Authorization',
    'cookie',
    'set-cookie',
    'Set-Cookie',
    'MASTER_KEY',
    'ANTHROPIC_API_KEY',
    'SESSION_SECRET',
    'ADMIN_PASSWORD_HASH',
    'api_key',
  ])('%s is sensitive', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  test.each(['msg', 'level', 'runId', 'keyboard', 'user'])('%s is not sensitive', (key) => {
    expect(isSensitiveKey(key)).toBe(false);
  });
});

describe('redactValue', () => {
  test('redacts nested objects and arrays without mutating the input', () => {
    const input = {
      runId: 'r1',
      headers: { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' },
      env: [{ SESSION_SECRET: SECRET, API_PORT: '3001' }],
    };
    const snapshot = structuredClone(input);
    expect(redactValue(input)).toEqual({
      runId: 'r1',
      headers: { authorization: REDACTED, 'content-type': 'application/json' },
      env: [{ SESSION_SECRET: REDACTED, API_PORT: '3001' }],
    });
    expect(input).toEqual(snapshot);
  });

  test('handles circular references', () => {
    const input: Record<string, unknown> = { password: SECRET };
    input.self = input;
    expect(redactValue(input)).toEqual({ password: REDACTED, self: '[Circular]' });
  });

  test('passes primitives and non-plain objects through', () => {
    const date = new Date(0);
    expect(redactValue('text')).toBe('text');
    expect(redactValue(null)).toBeNull();
    expect(redactValue(date)).toBe(date);
  });
});

describe('redactLogLine', () => {
  test('redacts a JSON line and keeps the trailing newline', () => {
    expect(redactLogLine(`{"msg":"x","SESSION_SECRET":"${SECRET}"}\n`)).toBe(
      `{"msg":"x","SESSION_SECRET":"${REDACTED}"}\n`,
    );
  });

  test('fails closed on a non-JSON line', () => {
    const out = redactLogLine(`password=${SECRET}\n`);
    expect(out).not.toContain(SECRET);
    expect(JSON.parse(out)).toMatchObject({ level: 'error' });
  });
});

describe('createLogger', () => {
  test('writes JSON lines with name, level label and ISO time', () => {
    const mem = memoryStream();
    const log = createLogger('test-service', { level: 'info', destination: mem.stream });
    log.info({ runId: 'r1' }, 'hello');

    const [record] = mem.records();
    expect(record).toMatchObject({
      name: 'test-service',
      level: 'info',
      msg: 'hello',
      runId: 'r1',
    });
    expect(typeof record?.time).toBe('string');
    expect(Number.isNaN(Date.parse(String(record?.time)))).toBe(false);
  });

  test('redacted fields never appear in the output', () => {
    const mem = memoryStream();
    const log = createLogger('test-service', { level: 'info', destination: mem.stream });
    log.info(
      {
        password: SECRET,
        req: { headers: { authorization: SECRET, cookie: SECRET } },
        res: { headers: { 'set-cookie': [SECRET] } },
        env: { MASTER_KEY: SECRET, SESSION_SECRET: SECRET, ADMIN_PASSWORD_HASH: SECRET },
        safe: 'visible',
      },
      'request done',
    );

    expect(mem.lines).toHaveLength(1);
    const raw = mem.lines[0] ?? '';
    expect(raw).not.toContain(SECRET);
    expect(raw).toContain('visible');

    const [record] = mem.records();
    expect(record).toMatchObject({
      password: REDACTED,
      req: { headers: { authorization: REDACTED, cookie: REDACTED } },
      res: { headers: { 'set-cookie': REDACTED } },
      env: { MASTER_KEY: REDACTED, SESSION_SECRET: REDACTED, ADMIN_PASSWORD_HASH: REDACTED },
    });
  });

  test('child logger bindings are redacted too', () => {
    const mem = memoryStream();
    const log = createLogger('test-service', { level: 'info', destination: mem.stream });
    log.child({ requestId: 'q1', authorization: SECRET }).info('child line');

    const raw = mem.lines[0] ?? '';
    expect(raw).not.toContain(SECRET);
    expect(mem.records()[0]).toMatchObject({ requestId: 'q1', authorization: REDACTED });
  });

  test('own properties of serialized errors are redacted', () => {
    const mem = memoryStream();
    const log = createLogger('test-service', { level: 'info', destination: mem.stream });
    const err = Object.assign(new Error('boom'), { config: { password: SECRET } });
    log.error({ err }, 'failed');

    const raw = mem.lines[0] ?? '';
    expect(raw).not.toContain(SECRET);
    expect(mem.records()[0]).toMatchObject({
      err: { message: 'boom', config: { password: REDACTED } },
    });
  });

  test('respects the given level', () => {
    const mem = memoryStream();
    const log = createLogger('test-service', { level: 'warn', destination: mem.stream });
    log.info('dropped');
    log.warn('kept');
    expect(mem.records().map((r) => r.msg)).toEqual(['kept']);
  });

  describe('default level from LOG_LEVEL', () => {
    const original = process.env.LOG_LEVEL;
    afterEach(() => {
      if (original === undefined) delete process.env.LOG_LEVEL;
      else process.env.LOG_LEVEL = original;
    });

    test('uses a valid LOG_LEVEL', () => {
      process.env.LOG_LEVEL = 'error';
      expect(createLogger('test-service', { destination: memoryStream().stream }).level).toBe(
        'error',
      );
    });

    test('falls back to info for an invalid or missing LOG_LEVEL', () => {
      process.env.LOG_LEVEL = 'verbose';
      expect(createLogger('test-service', { destination: memoryStream().stream }).level).toBe(
        'info',
      );
      delete process.env.LOG_LEVEL;
      expect(createLogger('test-service', { destination: memoryStream().stream }).level).toBe(
        'info',
      );
    });
  });
});

describe('format arguments (%j / %o) are redacted before formatting', () => {
  function logged(fn: (log: ReturnType<typeof createLogger>) => void): {
    raw: string;
    msg: unknown;
  } {
    const mem = memoryStream();
    fn(createLogger('test-service', { level: 'info', destination: mem.stream }));
    return { raw: mem.lines.join(''), msg: mem.records()[0]?.msg };
  }

  test("log.info('cfg %j', { password }) does not leak the password", () => {
    const { raw, msg } = logged((log) => log.info('cfg %j', { password: SECRET }));
    expect(raw).not.toContain(SECRET);
    expect(msg).toBe(`cfg {"password":"${REDACTED}"}`);
  });

  test('%o, %O, a merge object, a child logger and nested arrays', () => {
    const { raw, msg } = logged((log) =>
      log
        .child({ c: 1 })
        .info({ runId: 'r1' }, '%o %O', { apiKey: SECRET, ok: 1 }, [{ secretValue: SECRET }]),
    );
    expect(raw).not.toContain(SECRET);
    expect(msg).toBe(`{"apiKey":"${REDACTED}","ok":1} [{"secretValue":"${REDACTED}"}]`);
  });

  test('errors, toJSON and circular objects fail closed', () => {
    const err = Object.assign(new Error('boom'), { apiKey: SECRET });
    const circular: Record<string, unknown> = { password: SECRET };
    circular.self = circular;
    const { raw, msg } = logged((log) =>
      log.error('%j %j %j', err, { toJSON: () => ({ token: SECRET }) }, circular),
    );
    expect(raw).not.toContain(SECRET);
    expect(msg).toBe(`{"apiKey":"${REDACTED}"} {"token":"${REDACTED}"} '${REDACTED}'`);
  });

  test('%s keeps the text form of an error (content-redacted in msg)', () => {
    const { msg } = logged((log) => log.error('failed: %s', new Error('boom')));
    expect(msg).toBe('failed: Error: boom');
  });

  // Regression (T1c security review, finding 2): pino prepends the child `msgPrefix` to the
  // message before formatting, so a placeholder in the prefix shifts the argument counting.
  // pino's types parse the placeholders of a literal format string, so each call is spelled out.
  const password = { password: SECRET };
  test.each([
    [
      '[%j] ',
      (log: Logger) => log.child({}, { msgPrefix: '[%j] ' }).info('call %s', password),
      `[{"password":"${REDACTED}"}] call %s`,
    ],
    [
      'repo-100%o ',
      (log: Logger) => log.child({}, { msgPrefix: 'repo-100%o ' }).info('call %s', password),
      `repo-100{"password":"${REDACTED}"} call %s`,
    ],
    [
      '[%s] ',
      (log: Logger) => log.child({}, { msgPrefix: '[%s] ' }).info('call %j', password),
      '[[object Object]] call %j',
    ],
  ])('a msgPrefix %p with placeholders does not leak', (_prefix, call, expected) => {
    const { raw, msg } = logged(call);
    expect(raw).not.toContain(SECRET);
    expect(msg).toBe(expected);
  });

  test('nested child prefixes are counted together', () => {
    const { raw } = logged((log) =>
      log
        .child({}, { msgPrefix: '%j ' })
        .child({}, { msgPrefix: '%%x ' })
        .info({ runId: 'r1' }, 'call %s', { password: SECRET }),
    );
    expect(raw).not.toContain(SECRET);
  });
});

describe('redactLogArgs', () => {
  const obj = { password: SECRET };
  const red = { password: REDACTED };

  test('leaves calls without format arguments as they are', () => {
    expect(redactLogArgs(['plain'])).toEqual(['plain']);
    expect(redactLogArgs([obj, 'msg'])).toEqual([obj, 'msg']);
  });

  test('an object in the message position is redacted too', () => {
    expect(redactLogArgs([{ m: 1 }, obj])).toEqual([{ m: 1 }, red]);
    expect(redactLogArgs([undefined, obj])).toEqual([undefined, red]);
  });

  test.each([
    ['%s %j', [obj, obj], [obj, red]],
    ['%j %s', [obj, obj], [red, obj]],
    ['%% %d %j', [obj, obj], [obj, red]],
    ['%x %j', [obj, obj], [red, red]],
    ['no placeholder', [obj], [red]],
  ])('%j: only %s/%d/%i/%f arguments keep their object', (format, params, expected) => {
    expect(redactLogArgs([format, ...params])).toEqual([format, ...expected]);
    expect(redactLogArgs([{ m: 1 }, format, ...params])).toEqual([{ m: 1 }, format, ...expected]);
  });

  test.each([
    ['%j ', 'call %s', [obj], [red]],
    ['%s ', 'call %j', [obj, obj], [obj, red]],
    ['%% ', 'call %s', [obj], [obj]],
    ['', 'call %s', [obj], [obj]],
  ])('msgPrefix %p is counted before the message %p', (prefix, format, params, expected) => {
    expect(redactLogArgs([format, ...params], prefix)).toEqual([format, ...expected]);
  });

  test('a msgPrefix does not change the fail-closed handling of a non-string message', () => {
    expect(redactLogArgs([{ m: 1 }, 5, obj], '%s ')).toEqual([{ m: 1 }, 5, red]);
  });
});
