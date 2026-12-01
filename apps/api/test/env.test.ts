import { describe, expect, test } from 'bun:test';
import { DEFAULT_API_PORT, parseApiEnv } from '../src/env.ts';
import { FAKE_PASSWORD_HASH, FAKE_SESSION_SECRET } from './helpers.ts';

// Synthetic values only. The env is always passed explicitly: these tests never read `.env`.
const DB_URL = 'postgres://app:synthetic-pw-000@localhost:5432/agent_studio';
const AUTH = { ADMIN_PASSWORD_HASH: FAKE_PASSWORD_HASH, SESSION_SECRET: FAKE_SESSION_SECRET };
const PARSED_AUTH = {
  ...AUTH,
  COOKIE_SECURE: false,
  ALLOWED_HOSTS: ['localhost', '127.0.0.1', '::1'],
};

describe('parseApiEnv', () => {
  test('accepts a valid DATABASE_URL; API_PORT defaults to 3001, API_HOST to loopback', () => {
    const result = parseApiEnv({ DATABASE_URL: DB_URL, ...AUTH });
    const env = { DATABASE_URL: DB_URL, API_PORT: 3001, API_HOST: '127.0.0.1', ...PARSED_AUTH };
    expect(result).toEqual({ success: true, env });
    expect(DEFAULT_API_PORT).toBe(3001);
  });

  test('parses API_PORT and ignores unrelated variables', () => {
    const host = { DATABASE_URL: DB_URL, API_HOST: '0.0.0.0' };
    const result = parseApiEnv({ ...host, ...AUTH, API_PORT: '8081', MASTER_KEY: 'x' });
    expect(result).toEqual({ success: true, env: { ...host, ...PARSED_AUTH, API_PORT: 8081 } });
  });

  test('a missing DATABASE_URL is reported by name', () => {
    const result = parseApiEnv({ ...AUTH });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues).toEqual([
      { variable: 'DATABASE_URL', code: 'invalid_type', message: expect.any(String) },
    ]);
  });

  test.each([
    ['DATABASE_URL', { DATABASE_URL: 'mysql://root:synthetic-pw-000@db/x' }],
    ['DATABASE_URL', { DATABASE_URL: `${DB_URL}\n` }],
    ['DATABASE_URL', { DATABASE_URL: '' }],
    ['API_PORT', { DATABASE_URL: DB_URL, API_PORT: 'synthetic-pw-000' }],
    ['API_PORT', { DATABASE_URL: DB_URL, API_PORT: '0' }],
    ['API_PORT', { DATABASE_URL: DB_URL, API_PORT: '65536' }],
    ['API_PORT', { DATABASE_URL: DB_URL, API_PORT: '' }],
    ['API_PORT', { DATABASE_URL: DB_URL, API_PORT: '30 01' }],
    ['API_HOST', { DATABASE_URL: DB_URL, API_HOST: 'http://synthetic-pw-000/' }],
  ])('rejects an invalid %s without echoing any value', (variable, source) => {
    const result = parseApiEnv({ ...AUTH, ...source });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues.map((issue) => issue.variable)).toEqual([variable]);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('synthetic-pw-000');
    expect(serialized).not.toContain('mysql');
    expect(serialized).not.toContain('localhost');
    // Only name, code and message: no `input` or other fields from the Zod issue.
    for (const issue of result.issues) {
      expect(Object.keys(issue).sort()).toEqual(['code', 'message', 'variable']);
    }
  });

  test('reports every invalid variable', () => {
    const result = parseApiEnv({ API_PORT: 'x' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues.map((issue) => issue.variable).sort()).toEqual([
      'ADMIN_PASSWORD_HASH',
      'API_PORT',
      'DATABASE_URL',
      'SESSION_SECRET',
    ]);
  });

  test('COOKIE_SECURE=true turns on the Secure cookie flag', () => {
    const result = parseApiEnv({ DATABASE_URL: DB_URL, ...AUTH, COOKIE_SECURE: 'true' });
    expect(result.success && result.env.COOKIE_SECURE).toBe(true);
  });

  // The hash and the secret are never echoed. `=19=8,t=1,p=1` is what an unescaped hash
  // turns into after `$` expansion in `.env`.
  test.each([
    ['ADMIN_PASSWORD_HASH', { ADMIN_PASSWORD_HASH: undefined }],
    ['ADMIN_PASSWORD_HASH', { ADMIN_PASSWORD_HASH: FAKE_PASSWORD_HASH.slice(1) }],
    ['ADMIN_PASSWORD_HASH', { ADMIN_PASSWORD_HASH: '=19=8,t=1,p=1' }],
    ['ADMIN_PASSWORD_HASH', { ADMIN_PASSWORD_HASH: `$2b$10$${FAKE_SESSION_SECRET}` }],
    ['ADMIN_PASSWORD_HASH', { ADMIN_PASSWORD_HASH: `${FAKE_PASSWORD_HASH}\n` }],
    // Regex-shaped but bogus (M0-T5 security 3.): Bun.password.verify only returns false.
    ['ADMIN_PASSWORD_HASH', { ADMIN_PASSWORD_HASH: '$argon2id$v=19$m=65536,t=2,p=1$abc$def' }],
    ['ADMIN_PASSWORD_HASH', { ADMIN_PASSWORD_HASH: FAKE_PASSWORD_HASH.slice(0, -30) }],
    ['ADMIN_PASSWORD_HASH', { ADMIN_PASSWORD_HASH: FAKE_PASSWORD_HASH.replace('t=1', 't=0') }],
    ['ADMIN_PASSWORD_HASH', { ADMIN_PASSWORD_HASH: FAKE_PASSWORD_HASH.replace('v=19', 'v=16') }],
    ['ADMIN_PASSWORD_HASH', { ADMIN_PASSWORD_HASH: FAKE_PASSWORD_HASH.replace('m=8', 'm=4') }],
    ['ALLOWED_HOSTS', { ALLOWED_HOSTS: '' }],
    ['ALLOWED_HOSTS', { ALLOWED_HOSTS: 'localhost,127.0.0.1' }],
    ['ALLOWED_HOSTS', { ALLOWED_HOSTS: 'localhost:8080' }],
    ['ALLOWED_HOSTS', { ALLOWED_HOSTS: '*.example' }],
    ['SESSION_SECRET', { SESSION_SECRET: undefined }],
    ['SESSION_SECRET', { SESSION_SECRET: FAKE_SESSION_SECRET.slice(0, 31) }],
    ['COOKIE_SECURE', { COOKIE_SECURE: 'yes' }],
  ])('rejects %s without echoing its value', (variable, override) => {
    const result = parseApiEnv({ DATABASE_URL: DB_URL, ...AUTH, ...override });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues.map((issue) => issue.variable)).toEqual([variable]);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(FAKE_PASSWORD_HASH.slice(20));
    expect(serialized).not.toContain(FAKE_SESSION_SECRET.slice(0, 20));
  });

  test('ALLOWED_HOSTS: space separated, lower-cased, IPv6 brackets removed, deduplicated', () => {
    const result = parseApiEnv({
      DATABASE_URL: DB_URL,
      ...AUTH,
      ALLOWED_HOSTS: ' LocalHost\t127.0.0.1  [::1] agentstudio.vpn localhost ',
    });
    expect(result.success && result.env.ALLOWED_HOSTS).toEqual([
      'localhost',
      '127.0.0.1',
      '::1',
      'agentstudio.vpn',
    ]);
  });

  test('a hash from Bun.password.hash with default parameters is accepted', async () => {
    const hash = await Bun.password.hash('fake-admin-pw-t9');
    expect(parseApiEnv({ DATABASE_URL: DB_URL, ...AUTH, ADMIN_PASSWORD_HASH: hash }).success).toBe(
      true,
    );
  });
});
