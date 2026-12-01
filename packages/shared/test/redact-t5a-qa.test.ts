import { describe, expect, test } from 'bun:test';
import { isUrlKey, REDACTED, redactValue } from '../src/redact.ts';

const at = (k: string, v: unknown) => (redactValue({ [k]: v }) as Record<string, unknown>)[k];

describe('T5a QA: case, separator, digit and qualifier variants', () => {
  test.each([
    'PW',
    'Creds',
    'CSRF',
    'OTP',
    'PIN',
    'SID',
    'X-CSRF-Token',
    'api-key-v10',
    'token3',
    'Token_Value_Old',
    'secret_key_old_v2',
    'pw1',
    'PW_OLD',
    'tokenValueValue',
    'ｔｏｋｅｎ',
    'to​ken',
    'sessionValue',
    'api_key_value_old_v2',
  ])('%s is redacted', (key) => {
    expect(at(key, 'fake')).toBe(REDACTED);
  });

  test.each(['session-id', 'keyId', 'tokenCount', 'spin', 'device', 'pwa', 'sidecar', 'author'])(
    '%s stays visible',
    (key) => {
      expect(at(key, 'fake')).toBe('fake');
    },
  );

  test('the *tokens and commitHash exceptions hold with decorations', () => {
    expect(at('input_tokens_old', 5)).toBe(5);
    expect(at('input_tokens_old', 'x')).toBe(REDACTED);
    expect(at('accessTokens', ['a'])).toBe(REDACTED);
    expect(at('commitHash', 'abc1234')).toBe('abc1234');
    expect(at('commitHashValue', 'abc1234')).toBe('abc1234');
    expect(at('commitHash', 'not-a-hash-fake')).toBe(REDACTED);
    expect(at('secretCommitHash', 'abc1234')).toBe(REDACTED);
    expect(at('passwordTokens', 5)).toBe(REDACTED);
  });

  test('versioned URL keys are URL-redacted', () => {
    expect(isUrlKey('database_url_v2')).toBe(true);
    expect(at('DATABASE_URL_OLD', 'postgres://u:fakepw@h/d')).toBe('postgres://u:[REDACTED]@h/d');
  });
});

describe('T5a QA: linear time on pathological keys', () => {
  test.each(['value', '_value', 'Value_v1', 'v1', 'oldnew', '_', '1', 'tokenvalue', ' ', '-Old'])(
    'a 400k character key made of %j is fast',
    (unit) => {
      const key = unit.repeat(Math.ceil(400_000 / unit.length));
      const start = performance.now();
      redactValue({ [key]: 1, [`pin${key}`]: 1, [`${key}pin`]: 1 });
      expect(performance.now() - start).toBeLessThan(1500);
    },
  );
});
