import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app.ts';
import { LoginRateLimiter } from '../src/auth/rate-limit.ts';
import { SESSION_TTL_MS } from '../src/auth/session.ts';
import {
  FAKE_PASSWORD,
  fakeHealthRepository,
  memoryLogger,
  signedSessionCookie,
  testAuth,
} from './helpers.ts';

// QA probes for M0-T5, including the contract the web client (T8) relies on.
const T0 = new Date('2026-12-01T10:00:00.000Z');
const JSON_CT = { 'content-type': 'application/json' };

function setup() {
  const clock = { now: T0 };
  const { auth, rows } = testAuth({ rateLimiter: new LoginRateLimiter() });
  rows.clear();
  const app = createApp({
    healthRepository: fakeHealthRepository({}),
    auth,
    logger: memoryLogger().logger,
    clock: () => clock.now,
  });
  const login = (password: string, headers: Record<string, string> = {}) =>
    app.request('/auth/login', {
      method: 'POST',
      headers: { ...JSON_CT, ...headers },
      body: JSON.stringify({ password }),
    });
  return { app, clock, login };
}

const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

describe('T5 QA: web client (T8) contract', () => {
  test('same-origin logout without body or Content-Type is 200, then /auth/me is 401', async () => {
    const { app, login } = setup();
    const cookie = cookieOf(await login(FAKE_PASSWORD));
    const headers = { cookie, origin: 'http://localhost', 'sec-fetch-site': 'same-origin' };
    const out = await app.request('/auth/logout', { method: 'POST', headers });
    expect(out.status).toBe(200);
    expect((await app.request('/auth/me', { headers: { cookie } })).status).toBe(401);
  });
});

describe('T5 QA: login input and CSRF edges', () => {
  test.each([
    ['a unicode password', 'árvíztűrő😀'],
    ['a NUL byte', 'a\u0000b'],
    ['1024 characters', 'a'.repeat(1024)],
  ])('%s is checked and rejected with 401', async (_n, password) => {
    expect((await setup().login(password)).status).toBe(401);
  });

  test('1025 characters and an empty password are 400', async () => {
    const { login } = setup();
    expect((await login('a'.repeat(1025))).status).toBe(400);
    expect((await login('')).status).toBe(400);
  });

  test.each([
    ['a different port', { origin: 'http://localhost:3000' }],
    ['a look-alike host', { origin: 'http://localhost.evil.example' }],
    ['an empty Origin', { origin: '' }],
    ['Sec-Fetch-Site: none', { 'sec-fetch-site': 'none' }],
  ])('%s is 403', async (_n, headers) => {
    expect((await setup().login(FAKE_PASSWORD, headers)).status).toBe(403);
  });
});

describe('T5 QA: sessions and rate limit boundaries', () => {
  test('a session is valid 1 ms before 7 days and invalid exactly at 7 days', async () => {
    const { app, clock, login } = setup();
    const cookie = cookieOf(await login(FAKE_PASSWORD));
    const me = () => app.request('/auth/me', { headers: { cookie } });
    clock.now = new Date(T0.getTime() + SESSION_TTL_MS - 1);
    expect((await me()).status).toBe(200);
    clock.now = new Date(T0.getTime() + SESSION_TTL_MS);
    expect((await me()).status).toBe(401);
  });

  test('a token signed with another secret or a cookie name prefix is 401', async () => {
    const { app, login } = setup();
    const signed = decodeURIComponent(cookieOf(await login(FAKE_PASSWORD)).split('=')[1] ?? '');
    const token = signed.slice(0, signed.lastIndexOf('.'));
    const wrong = signedSessionCookie(token, 'fake-other-secret-0123456789abcdefgh');
    expect((await app.request('/auth/me', { headers: { cookie: wrong } })).status).toBe(401);
    const prefixed = `__Secure-as_session=${encodeURIComponent(signed)}`;
    expect((await app.request('/auth/me', { headers: { cookie: prefixed } })).status).toBe(401);
  });

  test('429 lasts until the oldest failure leaves the window, even for the right password', async () => {
    const { clock, login } = setup();
    for (let i = 0; i < 5; i++) await login('fake-wrong');
    clock.now = new Date(T0.getTime() + 59_000);
    const limited = await login(FAKE_PASSWORD);
    expect([limited.status, limited.headers.get('retry-after')]).toEqual([429, '1']);
    clock.now = new Date(T0.getTime() + 60_001);
    expect((await login(FAKE_PASSWORD)).status).toBe(200);
  });
});
