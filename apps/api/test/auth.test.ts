import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { authStatusSchema, errorResponseSchema } from '@agent-studio/shared';
import { createApp } from '../src/app.ts';
import type { AuthDeps } from '../src/app.ts';
import { LoginRateLimiter } from '../src/auth/rate-limit.ts';
import { SESSION_TTL_MS } from '../src/auth/session.ts';
import { bunVerifyPassword, INVALID_CREDENTIALS_MESSAGE } from '../src/routes/auth.ts';
import {
  FAKE_PASSWORD,
  FAKE_PASSWORD_HASH,
  FAKE_SESSION_SECRET,
  fakeHealthRepository,
  memoryLogger,
  signedSessionCookie,
  testAuth,
} from './helpers.ts';

const T0 = new Date('2026-12-01T10:00:00.000Z');
const WRONG = 'fake-wrong-pw-t5';

function setup(overrides: Partial<AuthDeps> = {}) {
  const mem = memoryLogger();
  const now = { value: T0 };
  let verifyCalls = 0;
  const { auth, rows } = testAuth({
    verifyPassword: (password, hash) => {
      verifyCalls += 1;
      return bunVerifyPassword(password, hash);
    },
    ...overrides,
  });
  rows.clear();
  const app = createApp({
    healthRepository: fakeHealthRepository({}),
    auth,
    logger: mem.logger,
    clock: () => now.value,
  });
  const login = (password: string, headers: Record<string, string> = {}) =>
    app.request('/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ password }),
    });
  const withCookie = (cookie: string, init: RequestInit = {}) => ({
    ...init,
    headers: { cookie, ...(init.headers as Record<string, string> | undefined) },
  });
  return {
    app,
    mem,
    rows,
    now,
    login,
    withCookie,
    verifyCalls: () => verifyCalls,
  };
}

/** `name=value` of the session cookie from a login response, and the raw token inside it. */
function sessionCookieOf(res: Response): { cookie: string; token: string; header: string } {
  const header = res.headers.get('set-cookie') ?? '';
  const cookie = header.split(';')[0] ?? '';
  const signed = decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1));
  return { cookie, token: signed.slice(0, signed.lastIndexOf('.')), header };
}

async function errorCode(res: Response): Promise<string> {
  return errorResponseSchema.parse(await res.json()).error.code;
}

describe('POST /auth/login', () => {
  test('the right password: 200, a signed HttpOnly SameSite=Strict session cookie', async () => {
    const { login } = setup();
    const res = await login(FAKE_PASSWORD);
    expect(res.status).toBe(200);
    expect(authStatusSchema.parse(await res.json())).toEqual({ authenticated: true });
    const { header, token } = sessionCookieOf(res);
    expect(header).toMatch(
      /^as_session=[^;]+; Max-Age=604800; Path=\/; HttpOnly; SameSite=Strict$/,
    );
    // 32 random bytes, base64url.
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  test('COOKIE_SECURE=true adds the Secure flag', async () => {
    const { login } = setup({ cookieSecure: true });
    const { header } = sessionCookieOf(await login(FAKE_PASSWORD));
    expect(header.split('; ')).toContain('Secure');
  });

  test('a wrong password: 401 INVALID_CREDENTIALS without a cookie or a session', async () => {
    const { login, rows } = setup();
    const res = await login(WRONG);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { code: 'INVALID_CREDENTIALS', message: INVALID_CREDENTIALS_MESSAGE },
    });
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(rows.size).toBe(0);
  });

  test.each([
    ['empty', { password: '' }],
    ['too long', { password: 'a'.repeat(1025) }],
    ['missing', {}],
    ['not a string', { password: 1 }],
  ])('%s password: 400 VALIDATION_ERROR, no password check', async (_n, body) => {
    const { app, verifyCalls } = setup();
    const res = await app.request('/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe('VALIDATION_ERROR');
    expect(verifyCalls()).toBe(0);
  });

  test('a 1024-character password is checked (401)', async () => {
    const { login, verifyCalls } = setup();
    expect((await login('a'.repeat(1024))).status).toBe(401);
    expect(verifyCalls()).toBe(1);
  });

  test('a non-JSON body is 415', async () => {
    const { app } = setup();
    const res = await app.request('/auth/login', { method: 'POST', body: 'password=x' });
    expect(res.status).toBe(415);
  });

  test('expired sessions are cleaned up on login', async () => {
    const { login, rows, now } = setup();
    await login(FAKE_PASSWORD);
    now.value = new Date(T0.getTime() + SESSION_TTL_MS);
    await login(FAKE_PASSWORD);
    expect(rows.size).toBe(1);
  });
});

describe('sessions', () => {
  test('only the SHA-256 hash of the token is stored', async () => {
    const { login, rows } = setup();
    const { token, cookie } = sessionCookieOf(await login(FAKE_PASSWORD));
    const [stored] = [...rows.values()];
    expect(stored?.tokenHash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(stored?.tokenHash).not.toBe(token);
    expect(JSON.stringify([...rows.values()])).not.toContain(token);
    expect(cookie).not.toContain(stored?.tokenHash ?? '?');
    expect(stored?.expiresAt).toEqual(new Date(T0.getTime() + SESSION_TTL_MS));
  });

  test('GET /auth/me: 200 with the session, 401 UNAUTHENTICATED without', async () => {
    const { app, login, withCookie } = setup();
    const { cookie } = sessionCookieOf(await login(FAKE_PASSWORD));
    const me = await app.request('/auth/me', withCookie(cookie));
    expect(me.status).toBe(200);
    expect(await me.json()).toEqual({ authenticated: true });
    const anonymous = await app.request('/auth/me');
    expect(anonymous.status).toBe(401);
    expect(await errorCode(anonymous)).toBe('UNAUTHENTICATED');
  });

  test('POST /auth/logout deletes the session and the cookie; the old cookie is 401', async () => {
    const { app, login, withCookie, rows } = setup();
    const { cookie } = sessionCookieOf(await login(FAKE_PASSWORD));
    const res = await app.request('/auth/logout', withCookie(cookie, { method: 'POST' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ authenticated: false });
    expect(res.headers.get('set-cookie')).toMatch(/^as_session=; Max-Age=0; Path=\/; HttpOnly/);
    expect(rows.size).toBe(0);
    expect((await app.request('/auth/me', withCookie(cookie))).status).toBe(401);
    expect((await app.request('/auth/logout', withCookie(cookie, { method: 'POST' }))).status).toBe(
      401,
    );
  });

  test('a session expires after 7 days (injected clock)', async () => {
    const { app, login, withCookie, now } = setup();
    const { cookie } = sessionCookieOf(await login(FAKE_PASSWORD));
    now.value = new Date(T0.getTime() + SESSION_TTL_MS - 1);
    expect((await app.request('/auth/me', withCookie(cookie))).status).toBe(200);
    now.value = new Date(T0.getTime() + SESSION_TTL_MS);
    expect((await app.request('/auth/me', withCookie(cookie))).status).toBe(401);
  });

  test('a forged or modified cookie is 401', async () => {
    const { app, login, withCookie } = setup();
    const { cookie, token } = sessionCookieOf(await login(FAKE_PASSWORD));
    const value = decodeURIComponent(cookie.slice('as_session='.length));
    const flipped = (s: string, i: number) =>
      s.slice(0, i) + (s[i] === 'A' ? 'B' : 'A') + s.slice(i + 1);
    const forged = [
      `as_session=${token}`, // unsigned
      `as_session=${encodeURIComponent(flipped(value, 0))}`, // token changed
      // signature changed: flip a char in the middle of the base64 HMAC, not the last data char,
      // whose low bits are padding and may decode to the same bytes (flaky).
      `as_session=${encodeURIComponent(flipped(value, value.lastIndexOf('.') + 10))}`, // signature changed
      signedSessionCookie(token, 'fake-other-secret-t5-0123456789abcdef'), // other key
      signedSessionCookie('x'.repeat(43)), // valid signature, unknown token
      signedSessionCookie(''),
    ];
    for (const c of forged) {
      expect((await app.request('/auth/me', withCookie(c))).status).toBe(401);
    }
    expect((await app.request('/auth/me', withCookie(cookie))).status).toBe(200);
  });
});

describe('default deny', () => {
  test('every route but GET /health and POST /auth/login needs a session', async () => {
    const { app } = setup();
    for (const [method, path] of [
      ['GET', '/nope'],
      ['POST', '/nope'],
      ['GET', '/'],
      ['GET', '/auth/me'],
      ['POST', '/auth/logout'],
      ['GET', '/auth/login'],
      ['POST', '/health'],
      ['GET', '/health/'],
      ['GET', '/agents'],
    ] as const) {
      const res = await app.request(path, { method });
      expect([method, path, res.status]).toEqual([method, path, 401]);
      expect(await errorCode(res)).toBe('UNAUTHENTICATED');
    }
    expect((await app.request('/health')).status).toBe(200);
  });
});

describe('CSRF (same-origin check on non-GET requests)', () => {
  test.each([
    ['a foreign Origin', { origin: 'https://evil.example' }],
    ['a foreign Origin with the same port', { origin: 'http://evil.example' }],
    ['Origin: null', { origin: 'null' }],
    ['Sec-Fetch-Site: cross-site', { 'sec-fetch-site': 'cross-site' }],
    ['Sec-Fetch-Site: same-site', { 'sec-fetch-site': 'same-site' }],
    [
      'same-origin fetch metadata with a foreign Origin',
      {
        'sec-fetch-site': 'same-origin',
        origin: 'https://evil.example',
      },
    ],
  ])('%s: 403 FORBIDDEN before the password check', async (_n, headers) => {
    const { login, verifyCalls } = setup();
    const res = await login(FAKE_PASSWORD, headers);
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe('FORBIDDEN');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(verifyCalls()).toBe(0);
  });

  test.each([
    ['the own Origin', { origin: 'http://localhost' }],
    [
      'Sec-Fetch-Site: same-origin',
      { 'sec-fetch-site': 'same-origin', origin: 'http://localhost' },
    ],
    ['no Origin (not a browser)', {}],
  ])('%s is allowed', async (_n, headers) => {
    const { login } = setup();
    expect((await login(FAKE_PASSWORD, headers)).status).toBe(200);
  });

  test('a cross-site logout keeps the session; a cross-site GET is allowed', async () => {
    const { app, login, withCookie, rows } = setup();
    const { cookie } = sessionCookieOf(await login(FAKE_PASSWORD));
    const evil = { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' };
    const res = await app.request(
      '/auth/logout',
      withCookie(cookie, { method: 'POST', headers: evil }),
    );
    expect(res.status).toBe(403);
    expect(rows.size).toBe(1);
    expect((await app.request('/auth/me', withCookie(cookie, { headers: evil }))).status).toBe(200);
  });
});

describe('login rate limit (5 failures per minute)', () => {
  test('the 6th attempt is 429 RATE_LIMITED with Retry-After, without a password check', async () => {
    const { login, now, verifyCalls } = setup();
    for (let i = 0; i < 5; i += 1) expect((await login(WRONG)).status).toBe(401);
    now.value = new Date(T0.getTime() + 20_000);
    for (const password of [WRONG, FAKE_PASSWORD]) {
      const res = await login(password);
      expect(res.status).toBe(429);
      expect(res.headers.get('retry-after')).toBe('40');
      expect(await res.json()).toEqual({
        error: { code: 'RATE_LIMITED', message: expect.any(String) },
      });
      expect(res.headers.get('set-cookie')).toBeNull();
    }
    expect(verifyCalls()).toBe(5);

    now.value = new Date(T0.getTime() + 60_000);
    expect((await login(WRONG)).status).toBe(401);
    expect((await login(FAKE_PASSWORD)).status).toBe(200);
  });

  test('a successful login resets the count', async () => {
    const { login } = setup();
    for (let i = 0; i < 4; i += 1) await login(WRONG);
    expect((await login(FAKE_PASSWORD)).status).toBe(200);
    for (let i = 0; i < 5; i += 1) expect((await login(WRONG)).status).toBe(401);
    expect((await login(WRONG)).status).toBe(429);
  });

  test('concurrent attempts cannot exceed the limit', async () => {
    const { login, verifyCalls } = setup();
    const statuses = (await Promise.all(Array.from({ length: 12 }, () => login(WRONG)))).map(
      (res) => res.status,
    );
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(7);
    expect(verifyCalls()).toBe(5);
  });

  test('the limiter on its own: a sliding window', () => {
    const limiter = new LoginRateLimiter(2, 1000);
    const at = (ms: number) => new Date(T0.getTime() + ms);
    expect(limiter.tryAttempt(at(0))).toEqual({ allowed: true });
    expect(limiter.tryAttempt(at(500))).toEqual({ allowed: true });
    expect(limiter.tryAttempt(at(999))).toEqual({ allowed: false, retryAfterSeconds: 1 });
    expect(limiter.tryAttempt(at(1000))).toEqual({ allowed: true });
    expect(limiter.tryAttempt(at(1001))).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });
});

describe('secrets stay out of the log', () => {
  test('a full auth flow logs no password, hash, token, cookie or secret', async () => {
    const { app, login, withCookie, mem, now } = setup();
    await login(WRONG);
    const res = await login(FAKE_PASSWORD);
    const { cookie, token } = sessionCookieOf(res);
    await app.request('/auth/me', withCookie(cookie));
    await app.request('/auth/logout', withCookie(cookie, { method: 'POST' }));
    for (let i = 0; i < 6; i += 1) await login(WRONG);
    now.value = new Date(T0.getTime() + 61_000);
    await login(FAKE_PASSWORD, { origin: 'https://evil.example' });

    const raw = mem.lines.join('');
    for (const secret of [
      FAKE_PASSWORD,
      WRONG,
      FAKE_PASSWORD_HASH,
      FAKE_PASSWORD_HASH.slice(-22),
      token,
      decodeURIComponent(cookie),
      FAKE_SESSION_SECRET,
    ]) {
      expect(raw).not.toContain(secret);
    }
    // Only fixed audit lines, without request fields (headers, body, cookie) of any name.
    const allowed = ['hostname', 'level', 'msg', 'name', 'pid', 'time'];
    for (const record of mem.records()) {
      expect(Object.keys(record).filter((key) => !allowed.includes(key))).toEqual([]);
    }
    expect(mem.records().map((r) => r.msg)).toEqual([
      'login failed: invalid credentials',
      'login succeeded',
      ...Array<string>(5).fill('login failed: invalid credentials'),
    ]);
  });

  test('a malformed ADMIN_PASSWORD_HASH fails with a fixed message', async () => {
    const malformed = '$argon2id$v=19$fake-malformed-t5';
    const error = await bunVerifyPassword(FAKE_PASSWORD, malformed).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain('fake-malformed-t5');
    expect((error as Error).cause).toBeUndefined();
  });
});
