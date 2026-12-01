import { describe, expect, test } from 'bun:test';
import { createLogger, redactLogArgs } from '../src/logger.ts';
import {
  isKeyCached,
  isSensitiveKey,
  REDACTED,
  redactString,
  redactUrl,
  redactValue,
} from '../src/redact.ts';

// QA for M0-T1c. Synthetic placeholder values only; never real secrets.
const PW = 'fake-pw-qa-000';
const KEY = 'sk-ant-FAKEfake123';

function capture() {
  const lines: string[] = [];
  const log = createLogger('qa', {
    level: 'trace',
    destination: { write: (m: string) => void lines.push(m) },
  });
  return { log, lines, text: () => lines.join('') };
}

describe('T1c QA: sk-ant- without lookbehind', () => {
  test.each([
    [`Bearer%20${KEY}`, 'Bearer%20'],
    [`key%3D${KEY}`, 'key%3D'],
    [`Bearer${KEY}`, 'Bearer'],
    [`\\n${KEY}`, '\\n'],
    [`a${KEY}`, 'a'],
    [`x=${KEY}&y=1`, 'x='],
    [`"${KEY}"`, '"'],
    [`${KEY}.tail`, ''],
  ])('%s has no key left', (input, prefix) => {
    const out = redactString(input);
    expect(out).not.toContain('FAKEfake123');
    expect(out.startsWith(`${prefix}${REDACTED}`)).toBe(true);
  });

  test('several keys in one string, separated by odd characters', () => {
    const out = redactString(`${KEY},${KEY};${KEY}\t${KEY}\n${KEY}`);
    expect(out.match(/FAKE/g)).toBeNull();
    expect(out.split(REDACTED).length - 1).toBe(5);
  });

  test('key inside an escaped JSON string survives the logger', () => {
    const { log, text } = capture();
    log.info({ payload: JSON.stringify({ note: `x\n${KEY}` }) }, `raw ${KEY}`);
    expect(text()).not.toContain('FAKEfake123');
  });

  test('bare prefix without body is untouched', () => {
    expect(redactString('sk-ant-')).toBe('sk-ant-');
    expect(redactString('sk-ant- trailing')).toBe('sk-ant- trailing');
  });

  test('non-ASCII look-alikes are not matched (documented limit, not a secret form)', () => {
    expect(redactString('sk‑ant‑FAKE12')).toBe('sk‑ant‑FAKE12');
  });
});

describe('T1c QA: derived key names', () => {
  test.each([
    'Password2',
    'PASSWORD2',
    'passwordConfirm',
    'password_confirmation',
    'user[password]',
    'user[password][0]',
    'secretValue',
    'privateKeyPem',
    'private_key_pem',
    'apiKey1',
    'api-key-2',
    'master_key_b64',
    'masterKeyBase64',
    'signingKeyHex',
    'password:',
    'password ',
    'ＰＡＳＳＷＯＲＤ',
    'pass​word',
    'pass­word',
    'dbPass:',
    'db_pass1',
    'basicAuth2',
    'access_token[0]',
    'accessToken_',
    'session_token_raw',
    'apiKeyEncrypted',
    'x_api_key',
  ])('%j is sensitive', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
    expect(redactValue({ [key]: PW })).toEqual({ [key]: REDACTED });
  });

  test.each([
    'keyboard',
    'keyId',
    'tokenType',
    'sessionId',
    'session_id',
    'bypass',
    'authMode',
    'oauth',
    'sha256',
    'x509',
    'hex',
    'raw',
    'bytes',
    'keyboard2',
    'tokenType1',
  ])('%s stays visible', (key) => {
    expect(isSensitiveKey(key)).toBe(false);
    expect(redactValue({ [key]: 'visible' })).toEqual({ [key]: 'visible' });
  });

  test.each(['passwordPolicy', 'secretaryName', 'cookieConsent', 'authorizationStatus'])(
    'over-redaction of %s is pinned',
    (key) => {
      expect(isSensitiveKey(key)).toBe(true);
    },
  );

  test('URL parameters with derived names are redacted', () => {
    const out = redactUrl(`https://h/p?password2=${PW}&user[password]=${PW}&ok=1`);
    expect(out).not.toContain(PW);
    expect(out).toContain('ok=1');
  });

  test('nested derived key inside arrays and objects', () => {
    const out = JSON.stringify(
      redactValue({ a: [{ passwordConfirm: PW }, { b: { apiKey1: PW } }] }),
    );
    expect(out).not.toContain(PW);
  });
});

describe('T1c QA: *tokens and commitHash exceptions', () => {
  test('counters stay visible, non-counters are redacted', () => {
    expect(
      redactValue({
        input_tokens: 5,
        inputTokens2: 3,
        cache_creation_input_tokens: 0,
        output_tokens: null,
        accessTokens: ['a'],
        tokens2: 'abc',
        tokens: PW,
      }),
    ).toEqual({
      input_tokens: 5,
      inputTokens2: 3,
      cache_creation_input_tokens: 0,
      output_tokens: null,
      accessTokens: REDACTED,
      tokens2: REDACTED,
      tokens: REDACTED,
    });
  });

  test('commit hash keeps git ids only', () => {
    const sha = 'a'.repeat(40);
    expect(
      redactValue({
        commitHash: sha,
        commit_hash_2: sha.slice(0, 7),
        mergeCommitHash: sha,
        'commitHash:': sha,
      }),
    ).toEqual({
      commitHash: sha,
      commit_hash_2: sha.slice(0, 7),
      mergeCommitHash: sha,
      'commitHash:': sha,
    });
    expect(redactValue({ commitHash: PW })).toEqual({ commitHash: REDACTED });
    expect(redactValue({ commitHash: 'abc' })).toEqual({ commitHash: REDACTED });
    expect(redactValue({ commitHash: { password: PW } })).toEqual({ commitHash: REDACTED });
  });

  test('"contains" rule beats both exceptions', () => {
    expect(
      redactValue({ passwordTokens: 5, cookie_tokens: 5, secretCommitHash: 'a'.repeat(40) }),
    ).toEqual({
      passwordTokens: REDACTED,
      cookie_tokens: REDACTED,
      secretCommitHash: REDACTED,
    });
  });
});

describe('T1c QA: pino format arguments', () => {
  test.each([
    ['%j', 'cfg %j'],
    ['%o', 'cfg %o'],
    ['%O', 'cfg %O'],
  ])('%s redacts the object', (_name, fmt) => {
    const { log, text } = capture();
    (log.info.bind(log) as (...a: unknown[]) => void)(fmt, { password: PW, ok: 1 });
    expect(text()).not.toContain(PW);
    expect(text()).toContain('ok');
  });

  test('mixed placeholders keep the right arguments redacted', () => {
    const { log, text } = capture();
    log.info('a %s b %j c %o d %d', 'x', { password: PW }, { secret: PW }, 7);
    expect(text()).not.toContain(PW);
    expect(JSON.parse(text()).msg).toBe(
      'a x b {"password":"[REDACTED]"} c {"secret":"[REDACTED]"} d 7',
    );
  });

  test('more arguments than placeholders never leak and never print', () => {
    const { log, text } = capture();
    (log.info.bind(log) as (...a: unknown[]) => void)('a %s', 'x', { password: PW }, [
      { token: PW },
    ]);
    expect(text()).not.toContain(PW);
  });

  test('%% does not consume an argument', () => {
    const { log, text } = capture();
    log.info('100%% %j', { password: PW });
    expect(JSON.parse(text()).msg).toBe('100% {"password":"[REDACTED]"}');
  });

  test('merge object and format args together, with and without child bindings', () => {
    const { log, text } = capture();
    log.child({ password: PW, a: 1 }).info({ secret: PW, ok: 1 }, 'cfg %j', { apiKey: PW });
    expect(text()).not.toContain(PW);
    const rec = JSON.parse(text());
    expect(rec.ok).toBe(1);
    expect(rec.msg).toBe('cfg {"apiKey":"[REDACTED]"}');
  });

  test('null and undefined merge slot', () => {
    const { log, text } = capture();
    const call = log.info.bind(log) as (...a: unknown[]) => void;
    call(null, 'cfg %j', { password: PW });
    call(undefined, 'cfg %j', { password: PW });
    expect(text()).not.toContain(PW);
  });

  test('err objects: own fields, message and stack are redacted', () => {
    const { log, text } = capture();
    const err = Object.assign(new Error(`boom ${KEY}`), { password: PW });
    log.info('e %j', err);
    log.error('e %s', err);
    log.error({ err }, 'x');
    log.error(err);
    expect(text()).not.toContain(PW);
    expect(text()).not.toContain('FAKEfake123');
  });

  test('circular, BigInt, throwing getter and throwing proxy become [REDACTED], not a throw', () => {
    const { log, text, lines } = capture();
    const circ: Record<string, unknown> = { password: PW };
    circ.self = circ;
    log.info('c %j', circ);
    log.info('b %j', { n: 10n, password: PW });
    log.info('g %j', {
      get x(): never {
        throw new Error('boom');
      },
      password: PW,
    });
    log.info(
      'p %j',
      new Proxy(
        {},
        {
          ownKeys: () => {
            throw new Error('t');
          },
        },
      ),
    );
    expect(lines.length).toBe(4);
    expect(text()).not.toContain(PW);
  });

  test('toJSON that returns secrets is redacted', () => {
    const { log, text } = capture();
    log.info('t %j', { toJSON: () => ({ password: PW }) });
    expect(text()).not.toContain(PW);
  });

  test('nested arrays and URL/key content inside %j', () => {
    const { log, text } = capture();
    log.info('x %j', [{ password: PW }, [{ note: KEY, url: `postgres://u:${PW}@h/db` }]]);
    expect(text()).not.toContain(PW);
    expect(text()).not.toContain('FAKEfake123');
  });

  test('all levels go through the hook', () => {
    const { log, text } = capture();
    for (const level of ['fatal', 'error', 'warn', 'info', 'debug', 'trace'] as const) {
      log[level]('l %j', { password: PW });
    }
    expect(text()).not.toContain(PW);
    expect(text().split('\n').filter(Boolean).length).toBe(6);
  });

  test('redactLogArgs does not mutate its input', () => {
    const arg = { password: PW };
    const args = ['f %j', arg];
    const out = redactLogArgs(args);
    expect(arg.password).toBe(PW);
    expect(args[1]).toBe(arg);
    expect(out[1]).toEqual({ password: REDACTED });
  });

  test('differential fuzz against pino: no placeholder layout leaks an object argument', () => {
    const alphabet = [
      '%s',
      '%d',
      '%i',
      '%f',
      '%j',
      '%o',
      '%O',
      '%%',
      '%x',
      '%',
      'a',
      ' ',
      '%z',
      '%5',
    ];
    let seed = 7;
    const rand = (n: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let n = 0; n < 3000; n += 1) {
      const { log, text } = capture();
      let format = '';
      for (let i = 0, k = 1 + rand(6); i < k; i += 1) format += alphabet[rand(alphabet.length)];
      const args: unknown[] = [];
      for (let i = 0, k = rand(5); i < k; i += 1) {
        const t = rand(4);
        args.push(t === 0 ? { password: PW } : t === 1 ? 's' : t === 2 ? [{ secret: PW }] : null);
      }
      const lead = rand(3);
      const call = log.info.bind(log) as (...a: unknown[]) => void;
      if (lead === 0) call(format, ...args);
      else if (lead === 1) call({ ok: 1 }, format, ...args);
      else call(null, format, ...args);
      expect(text(), `format ${JSON.stringify(format)}`).not.toContain(PW);
    }
  });
});

describe('T1c QA: key cache bounds', () => {
  test('boundary at 256 UTF-16 units, sensitive or not', () => {
    const at = `x${'a'.repeat(255)}`;
    const over = `x${'a'.repeat(256)}`;
    const overSecret = `${'a'.repeat(300)}password`;
    redactValue({ [at]: 1, [over]: 1, [overSecret]: 1 });
    expect(isKeyCached(at)).toBe(true);
    expect(isKeyCached(over)).toBe(false);
    expect(isKeyCached(overSecret)).toBe(false);
    expect(redactValue({ [overSecret]: PW })).toEqual({ [overSecret]: REDACTED });
  });

  test('many distinct keys cannot grow the cache beyond its limit and stay correct', () => {
    const many: Record<string, unknown> = {};
    for (let i = 0; i < 10_000; i += 1) many[`qa_k${i}`] = 1;
    redactValue(many);
    // The map is cleared at 4096 entries, so the earliest keys are gone, the latest remain.
    expect(isKeyCached('qa_k0')).toBe(false);
    expect(isKeyCached('qa_k9999')).toBe(true);
    // Classification after a clear is still right.
    expect(redactValue({ qa_k0: 1, apiKey: PW })).toEqual({ qa_k0: 1, apiKey: REDACTED });
  });
});

describe('T1c QA: linear time on pathological input', () => {
  const N = 400_000;
  const budgetMs = 1500;
  const cases: Array<[string, () => void]> = [
    ['sk-ant- repeated', () => redactString('sk-ant-'.repeat(N / 7))],
    ['sk-ant- long body', () => redactString(`sk-ant-${'a'.repeat(N)}`)],
    ['near-miss sk-an', () => redactString('sk-an'.repeat(N / 5))],
    ['key of punctuation', () => isSensitiveKey(`a${'!'.repeat(N)}`)],
    ['key of digits', () => isSensitiveKey(`pass${'1'.repeat(N)}`)],
    ['key of qualifiers', () => isSensitiveKey('b64'.repeat(N / 3))],
    ['key alternating pass_', () => isSensitiveKey(`${'a_'.repeat(N / 2)}pass_`)],
    ['key of brackets', () => isSensitiveKey(`${'['.repeat(N)}pass${']'.repeat(N)}`)],
    ['key of combining marks', () => isSensitiveKey('é́'.repeat(N / 2))],
    ['key of whitespace', () => isSensitiveKey(`pass${' '.repeat(N)}x`)],
    ['redactLogArgs many %', () => redactLogArgs(['%'.repeat(N), { a: 1 }])],
    ['redactLogArgs many %s', () => redactLogArgs(['%s'.repeat(N / 2), { a: 1 }, { b: 2 }])],
  ];
  test.each(cases)('%s', (_name, run) => {
    const start = performance.now();
    run();
    expect(performance.now() - start).toBeLessThan(budgetMs);
  });
});

describe('T1c QA: known residual gaps (not pinned as correct)', () => {
  // Derived names that the "contains" list does not cover. Documented in the tester handoff.
  // Closed in T5a (neutral decorations and `base64url` are stripped): redact-t5a.test.ts.
  test.each(['tokenValue', 'keyValue', 'pwdConfirm', 'passConfirm', 'token_v2', 'keyBase64url'])(
    '%s is redacted since T5a',
    (key) => {
      expect(isSensitiveKey(key)).toBe(true);
    },
  );
  test.todo('percent-encoded hyphen (sk%2Dant-...) and uppercase SK-ANT- are not matched');
});
