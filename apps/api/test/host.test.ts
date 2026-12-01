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

  test('a configured VPN host name is allowed and the default names no longer are', async () => {
    const { app } = appWith(['agentstudio.vpn']);
    expect((await app.fetch(requestWithHost('agentstudio.vpn:8080'))).status).toBe(200);
    expect((await app.fetch(requestWithHost('localhost:8080'))).status).toBe(403);
  });

  test.each(['127.0.0.1:3001', '127.0.0.1', '[::1]:3001', '[::1]'])(
    'literal loopback %p is always allowed, even with a VPN-only list',
    async (host) => {
      const res = await appWith(['agentstudio.vpn']).app.fetch(requestWithHost(host));
      expect(res.status).toBe(200);
    },
  );

  test.each(['127.0.0.2', '127.1', '0x7f000001', '2130706433', '[::ffff:127.0.0.1]', '[0::1]'])(
    'other loopback spellings %p are not literal loopback and stay 403',
    async (host) => {
      const res = await appWith(['agentstudio.vpn']).app.fetch(requestWithHost(host));
      expect(res.status).toBe(403);
    },
  );

  test('a request URL that does not parse is 403 without a log record', async () => {
    const { app, mem } = appWith();
    const req = new Request('http://localhost/health', { headers: { host: 'localhost' } });
    // What Bun hands over for `Host: localhost:99999`: a URL string `new URL` rejects.
    Object.defineProperty(req, 'url', { value: 'http://localhost:99999/health' });
    const res = await app.fetch(req);
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
    expect(mem.records()).toEqual([]);
  });

  test('an absolute-form target with a foreign host is refused even with an allowed Host', async () => {
    const { app } = appWith();
    const req = new Request('http://evil.example/health', { headers: { host: 'localhost' } });
    expect((await app.fetch(req)).status).toBe(403);
  });
});

describe('Host allowlist on a real Bun.serve (raw socket, M0-T9 security L1)', () => {
  /** Sends `raw` on a fresh TCP connection and returns everything until the server closes it. */
  function rawRequest(port: number, raw: string): Promise<string> {
    return new Promise((resolve, reject) => {
      let received = '';
      Bun.connect({
        hostname: '127.0.0.1',
        port,
        socket: {
          open(socket) {
            socket.write(raw);
          },
          data(_socket, chunk) {
            received += chunk.toString();
          },
          close() {
            resolve(received);
          },
          error(_socket, err) {
            reject(err);
          },
        },
      }).catch(reject);
    });
  }

  test.each([
    [
      'an invalid port',
      'GET /health HTTP/1.1\r\nHost: localhost:99999\r\nConnection: close\r\n\r\n',
    ],
    ['HTTP/1.0 without Host', 'GET /health HTTP/1.0\r\n\r\n'],
    [
      'an absolute-form target with a bad port',
      'GET http://localhost:99999/health HTTP/1.0\r\nHost: localhost:99999\r\n\r\n',
    ],
  ])('%s is 403 FORBIDDEN with no log record', async (_name, raw) => {
    const { app, mem } = appWith();
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      development: false,
      fetch: app.fetch,
    });
    try {
      const response = await rawRequest(server.port ?? 0, raw);
      expect(response).toStartWith('HTTP/1.1 403 ');
      expect(response).toContain('"FORBIDDEN"');
      expect(mem.records()).toEqual([]);
    } finally {
      await server.stop(true);
    }
  });

  test('a valid Host still reaches the route', async () => {
    const { app } = appWith();
    const server = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      development: false,
      fetch: app.fetch,
    });
    try {
      const response = await rawRequest(
        server.port ?? 0,
        'GET /health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n',
      );
      expect(response).toStartWith('HTTP/1.1 200 ');
    } finally {
      await server.stop(true);
    }
  });
});
