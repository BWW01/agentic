import { describe, expect, test } from 'bun:test';
import { createLogger } from '../src/logger.ts';
import { isSensitiveKey, isUrlKey, REDACTED, redactValue } from '../src/redact.ts';

// Obviously fake values only.
const FAKE = 'fake-secret-t5a-000';

describe('T5a: derived and short key names (T1c security 1. and 3.)', () => {
  test.each([
    // T5a plan list
    'authHeader',
    'MASTER_KEY_V2',
    'MASTER_KEY_OLD',
    'MASTER_KEY_NEW',
    'SESSION_TOKEN_V2',
    'tokenValue',
    'bearerValue',
    'JWT_V2',
    'keyMaterial',
    'master_key_b64_enc',
    'pw',
    'creds',
    'csrf',
    '_csrf',
    'sid',
    'connect.sid',
    'otp',
    'pin',
    // the rest of the T1c security 1. / 3. examples
    'auth_header',
    'basicAuthHeader',
    'authValue',
    'MASTER_KEY_PREVIOUS',
    'ENCRYPTION_KEY_PRIMARY',
    'api_token_v2',
    'signing_key_hex_v2',
    'dbPassHex',
    'smtp_pass_old',
    'dbPw',
    'adminPw',
    'dbCreds',
    'as_csrf',
    'xsrf',
    'totp',
    // shapes of the same rules
    'apiTokenV2',
    'session_token_v12_old',
    'keyBase64url',
    'sessionSid',
    'userPin',
    'USER_PIN',
    'sms_otp',
    'PIN',
    'OTP',
  ])('%j is sensitive', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
    expect(redactValue({ [key]: FAKE })).toEqual({ [key]: REDACTED });
  });

  test.each([
    // over-redaction pinned on purpose (fail closed): a neutral word after a sensitive one
    'hash_value',
    'hashHeader',
    'sessionData',
    'sessionNew',
    'tokenString',
    'keyText',
    'key_input',
    'AccountSid',
  ])('over-redaction of %j is pinned', (key) => {
    expect(isSensitiveKey(key)).toBe(true);
  });

  test.each([
    'sessionId',
    'session_id',
    'keyId',
    'tokenType',
    'tokenCount',
    'tokenUsage',
    'token_count',
    'authMode',
    'author',
    'oauth',
    'bypass',
    // short words only count as the last word, not glued into another word
    'spin',
    'SPIN',
    'mapping',
    'pinned',
    'pinCount',
    'sidebar',
    'inside',
    'otpEnabled',
    'hotp',
    'laptop',
    // decorations alone, or after an ordinary word
    'value',
    'header',
    'old_value',
    'threshold',
    'context',
    'metadata',
    'renew',
    'concurrent',
    'version',
    'curl_version',
    'dev2',
    'v2',
  ])('%j stays visible', (key) => {
    expect(isSensitiveKey(key)).toBe(false);
    expect(redactValue({ [key]: 'visible' })).toEqual({ [key]: 'visible' });
  });

  test('*tokens counters keep their value rule after decorations', () => {
    expect(
      redactValue({
        input_tokens_old: 5,
        outputTokensV2: 7,
        tokens_value: null,
        accessTokensV2: [FAKE],
        input_tokens_new: FAKE,
      }),
    ).toEqual({
      input_tokens_old: 5,
      outputTokensV2: 7,
      tokens_value: null,
      accessTokensV2: REDACTED,
      input_tokens_new: REDACTED,
    });
  });

  test('commitHash keeps its value rule after decorations', () => {
    expect(
      redactValue({ commitHashOld: 'abc1234', commit_hash_v2: FAKE, mergeCommitHashValue: 'f00d' }),
    ).toEqual({
      commitHashOld: 'abc1234',
      commit_hash_v2: REDACTED,
      mergeCommitHashValue: REDACTED,
    });
  });

  test('a decorated URL key still gets URL redaction', () => {
    expect(isUrlKey('DATABASE_URL_OLD')).toBe(true);
    expect(isUrlKey('database_url_v2')).toBe(true);
    expect(
      redactValue({ DATABASE_URL_OLD: `postgres://app:${FAKE}@db/app?sslpassword=${FAKE}` }),
    ).toEqual({ DATABASE_URL_OLD: `postgres://app:${REDACTED}@db/app?sslpassword=${REDACTED}` });
  });

  test('the logger redacts the new names in a real log line', () => {
    const lines: string[] = [];
    const log = createLogger('t5a', { destination: { write: (line: string) => lines.push(line) } });
    log.info({ authHeader: `Bearer ${FAKE}`, sid: FAKE, csrf: FAKE, req: { pin: FAKE } }, 'x');
    expect(lines.join('')).not.toContain(FAKE);
  });
});

describe('T5a: decoration stripping stays linear', () => {
  const N = 400_000;
  const budgetMs = 1500;
  test.each([
    ['old repeated', 'old'.repeat(N / 3)],
    ['_v9 repeated', '_v9'.repeat(N / 3)],
    ['value repeated', `key${'Value'.repeat(N / 5)}`],
    ['b64url repeated', 'b64url'.repeat(N / 6)],
    ['digits after v', `v${'1'.repeat(N)}`],
    ['near-miss words', 'alue'.repeat(N / 4)],
    ['decorations and noise', 'a_old_'.repeat(N / 6)],
  ])('%s', (_name, key) => {
    const start = performance.now();
    isSensitiveKey(key);
    isUrlKey(key);
    expect(performance.now() - start).toBeLessThan(budgetMs);
  });
});
