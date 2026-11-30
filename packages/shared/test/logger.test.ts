import { afterEach, describe, expect, test } from 'bun:test';
import {
  createLogger,
  isSensitiveKey,
  REDACTED,
  redactLogLine,
  redactSecrets,
} from '../src/logger.ts';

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

  test.each(['msg', 'level', 'runId', 'keyboard', 'hash', 'secretary', 'key', 'user'])(
    '%s is not sensitive',
    (key) => {
      expect(isSensitiveKey(key)).toBe(false);
    },
  );
});

describe('redactSecrets', () => {
  test('redacts nested objects and arrays without mutating the input', () => {
    const input = {
      runId: 'r1',
      headers: { authorization: `Bearer ${SECRET}`, 'content-type': 'application/json' },
      env: [{ SESSION_SECRET: SECRET, API_PORT: '3001' }],
    };
    const snapshot = structuredClone(input);
    expect(redactSecrets(input)).toEqual({
      runId: 'r1',
      headers: { authorization: REDACTED, 'content-type': 'application/json' },
      env: [{ SESSION_SECRET: REDACTED, API_PORT: '3001' }],
    });
    expect(input).toEqual(snapshot);
  });

  test('handles circular references', () => {
    const input: Record<string, unknown> = { password: SECRET };
    input.self = input;
    expect(redactSecrets(input)).toEqual({ password: REDACTED, self: '[Circular]' });
  });

  test('passes primitives and non-plain objects through', () => {
    const date = new Date(0);
    expect(redactSecrets('text')).toBe('text');
    expect(redactSecrets(null)).toBeNull();
    expect(redactSecrets(date)).toBe(date);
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
