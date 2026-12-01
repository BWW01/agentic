import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app.ts';
import { hostAllowlist, hostnameOf, normalizeHostEntry } from '../src/middleware/host.ts';
import { fakeHealthRepository, memoryLogger, testAuth } from './helpers.ts';

function appWith(allowedHosts?: readonly string[]) {
  const mem = memoryLogger();
  const { auth } = testAuth();
  const app = createApp({
    healthRepository: fakeHealthRepository({}),
    auth,
    logger: mem.logger,
    ...(allowedHosts === undefined ? {} : { allowedHosts }),
  });
  return { app, mem };
}

/** A request as the server sees it: the URL is built from the `Host` header. */
function requestWithHost(host: string, path = '/health', init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  headers.set('host', host);
  return new Request(`http://${host}${path}`, { ...init, headers });
}

describe('normalizeHostEntry / hostnameOf', () => {
  test.each([
    ['localhost', 'localhost'],
    [' LOCALHOST ', 'localhost'],
    ['127.0.0.1', '127.0.0.1'],
    ['[::1]', '::1'],
    ['::1', '::1'],
    ['agentstudio.vpn', 'agentstudio.vpn'],
  ])('accepts %p', (entry, expected) => {
    expect(normalizeHostEntry(entry)).toBe(expected);
  });

  test.each(['', 'localhost:8080', '*.example', 'a,b', 'user@host', 'http://x', 'a b'])(
    'rejects %p',
    (entry) => {
      expect(normalizeHostEntry(entry)).toBeNull();
    },
  );

  test.each([
    ['localhost:8080', 'localhost'],
    ['LOCALHOST', 'localhost'],
    ['[::1]:3001', '::1'],
    ['127.0.0.1', '127.0.0.1'],
    ['evil.example:8080', 'evil.example'],
    ['user@localhost', null],
    ['localhost/x', null],
    ['localhost:port', null],
    ['', null],
  ])('hostnameOf(%p) is %p', (header, expected) => {
    expect(hostnameOf(header)).toBe(expected);
  });

  test('an invalid configured entry fails fast', () => {
    expect(() => hostAllowlist(['localhost:8080'])).toThrow('invalid allowed host entry');
  });
});

describe('Host allowlist middleware (DNS rebinding, M0-T5 security 1.)', () => {
  test.each(['localhost:8080', '127.0.0.1:3001', '[::1]:8080', 'LocalHost'])(
    'default list: %p is allowed',
    async (host) => {
      const res = await appWith().app.fetch(requestWithHost(host));
      expect(res.status).toBe(200);
    },
  );

  test.each(['evil.example:8080', 'evil.example', '127.0.0.2', 'localhost.evil.example'])(
    'default list: %p is 403 FORBIDDEN',
    async (host) => {
      const res = await appWith().app.fetch(requestWithHost(host));
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
    },
  );

  test('a rebound login is refused before the body, CSRF, rate limit and audit log', async () => {
    const { app, mem } = appWith();
    for (let i = 0; i < 10; i += 1) {
      const res = await app.fetch(
        requestWithHost('evil.example:8080', '/auth/login', {
          method: 'POST',
          headers: {
            origin: 'http://evil.example:8080',
            'sec-fetch-site': 'same-origin',
            'content-type': 'application/json',
          },
          body: JSON.stringify({ password: 'fake-guess' }),
        }),
      );
      expect(res.status).toBe(403);
    }
    expect(mem.records()).toEqual([]);
    // The admin is not locked out: the limiter saw none of the attempts.
    const ok = await app.fetch(
      requestWithHost('localhost:8080', '/auth/login', {
        method: 'POST',
        headers: { origin: 'http://localhost:8080', 'content-type': 'application/json' },
        body: JSON.stringify({ password: 'wrong-but-counted' }),
      }),
    );
    expect(ok.status).toBe(401);
  });

  test('a configured VPN host name is allowed and the defaults no longer are', async () => {
    const { app } = appWith(['agentstudio.vpn']);
    expect((await app.fetch(requestWithHost('agentstudio.vpn:8080'))).status).toBe(200);
    expect((await app.fetch(requestWithHost('localhost:8080'))).status).toBe(403);
  });

  test('an absolute-form target with a foreign host is refused even with an allowed Host', async () => {
    const { app } = appWith();
    const req = new Request('http://evil.example/health', { headers: { host: 'localhost' } });
    expect((await app.fetch(req)).status).toBe(403);
  });
});
