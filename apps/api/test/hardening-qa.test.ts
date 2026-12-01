import { afterAll, describe, expect, test } from 'bun:test';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { createApp } from '../src/app.ts';
import { parseJsonBody } from '../src/middleware/error.ts';
import { fakeHealthRepository, memoryLogger, testAuth, withSession } from './helpers.ts';

// Obviously fake value only.
const FAKE = 'hunter2fakeT5aQA';
const MAX = 32;

const mem = memoryLogger();
const { auth, cookie } = testAuth();
const raw = createApp({
  healthRepository: fakeHealthRepository({}),
  auth,
  logger: mem.logger,
  maxBodyBytes: MAX,
});
raw.post('/json', async (c) => c.json(await parseJsonBody(c, z.object({ a: z.string() }))));
raw.post('/echo', async (c) => c.text(String((await c.req.text()).length)));
raw.get('/throw-string', () => {
  throw `plain ${FAKE}`;
});
raw.get('/http/:s', (c) => {
  throw new HTTPException(Number(c.req.param('s')) as 418, { message: FAKE });
});
const app = withSession(raw, cookie);
const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: app.fetch });
afterAll(() => void server.stop(true));
const url = (p: string) => `http://127.0.0.1:${server.port}${p}`;

function chunked(sizes: number[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(ctl) {
      for (const n of sizes) ctl.enqueue(new TextEncoder().encode('a'.repeat(n)));
      ctl.close();
    },
  });
}

describe('QA: body limit over real HTTP', () => {
  test('chunked body exactly at the limit passes, limit + 1 is 413', async () => {
    const init = { method: 'POST', duplex: 'half' } as const;
    const ok = await fetch(url('/echo'), { ...init, body: chunked([10, 10, 12]) });
    expect([ok.status, await ok.text()]).toEqual([200, String(MAX)]);
    const over = await fetch(url('/echo'), { ...init, body: chunked([10, 10, 13]) });
    expect(over.status).toBe(413);
  });

  test('a huge declared Content-Length (raw socket, no body sent) is 413', async () => {
    let reply = '';
    const done = Promise.withResolvers<void>();
    const sock = await Bun.connect({
      hostname: '127.0.0.1',
      port: server.port as number,
      socket: {
        open(s) {
          s.write('POST /echo HTTP/1.1\r\nHost: x\r\nContent-Length: 99999999999\r\n\r\n');
        },
        data(_s, d) {
          reply += d.toString();
          if (reply.includes('\r\n\r\n')) done.resolve();
        },
        close: () => done.resolve(),
        error: () => done.resolve(),
      },
    });
    await done.promise;
    sock.end();
    expect(reply.split('\r\n')[0]).toMatch(/ (413|400) /);
  });

  test('multi-byte text is limited by bytes, not characters', async () => {
    const ok = await app.request('/echo', { method: 'POST', body: 'é'.repeat(MAX / 2) });
    expect(ok.status).toBe(200);
    const over = await app.request('/echo', { method: 'POST', body: 'é'.repeat(MAX / 2 + 1) });
    expect(over.status).toBe(413);
  });

  test('an oversized body to an unknown route is 413 (documented), the 413 text is fixed', async () => {
    const res = await app.request('/nope', { method: 'POST', body: 'a'.repeat(MAX + 1) });
    expect(res.status).toBe(413);
    expect(await res.text()).not.toContain('a'.repeat(MAX));
  });
});

describe('QA: JSON parsing edge cases', () => {
  const JSON_CT = { 'content-type': 'application/json' };
  test.each([
    ['truncated', `{"a": "${FAKE}`, JSON_CT],
    ['charset parameter', `{"a": ${FAKE}`, { 'content-type': 'Application/JSON; charset=utf-8' }],
    ['invalid utf-8 escape', `{"a": "\\u12${FAKE}"}`, JSON_CT],
    ['empty body', '', JSON_CT],
  ])('%s is 400 and leaks nothing', async (_n, raw, headers) => {
    mem.lines.length = 0;
    const res = await app.request('/json', { method: 'POST', body: raw, headers });
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain(FAKE);
    expect(mem.lines.join('')).not.toContain(FAKE);
  });

  // T5a security 5.: a CORS "simple request" body type is refused before it is read.
  test.each([
    ['text/plain', { 'content-type': 'text/plain' }],
    ['no explicit content-type', {}],
    ['form', { 'content-type': 'application/x-www-form-urlencoded' }],
    ['multipart', { 'content-type': 'multipart/form-data; boundary=x' }],
    ['json lookalike', { 'content-type': 'application/jsonx' }],
  ])('%s is 415 UNSUPPORTED_MEDIA_TYPE, unread and not logged', async (_n, headers) => {
    mem.lines.length = 0;
    const res = await app.request('/json', { method: 'POST', body: `{"a": ${FAKE}}`, headers });
    expect(res.status).toBe(415);
    const text = await res.text();
    expect(JSON.parse(text).error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(text).not.toContain(FAKE);
    expect(mem.lines).toHaveLength(0);
  });

  test.each(['null', '[]', '"s"', '1', '{"a":1}', '{"a":"x","é":"ő"}'])(
    'valid JSON %s never gives 500',
    async (raw) => {
      const res = await app.request('/json', { method: 'POST', body: raw, headers: JSON_CT });
      expect([200, 400]).toContain(res.status);
    },
  );

  test('a body with accents and a long string within the limit parses', async () => {
    const res = await app.request('/json', {
      method: 'POST',
      body: '{"a":"árvíztűrő"}',
      headers: { 'content-type': 'application/json' },
    });
    expect(res.status).toBe(200);
  });
});

describe('QA: other thrown values and statuses', () => {
  test('a thrown string is 500 INTERNAL and its text is not logged', async () => {
    mem.lines.length = 0;
    const res = await app.request('/throw-string');
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain(FAKE);
    expect(mem.lines.join('')).not.toContain(FAKE);
  });

  test.each([402, 405, 418, 422, 451])('%d is kept with the BAD_REQUEST code', async (s) => {
    mem.lines.length = 0;
    const res = await app.request(`/http/${s}`);
    expect(res.status).toBe(s);
    const text = await res.text();
    expect(JSON.parse(text).error.code).toBe('BAD_REQUEST');
    expect(text).not.toContain(FAKE);
    expect(mem.lines).toHaveLength(0);
  });
});

describe('QA: fatal handler with nested secret-bearing errors', () => {
  test('a secret in the cause chain and in extra props is redacted from the fatal log', async () => {
    const { installFatalHandlers } = await import('../src/fatal.ts');
    const m = memoryLogger();
    const handlers: Record<string, (r: unknown) => void> = {};
    const exits: number[] = [];
    installFatalHandlers(m.logger, {
      on: (e, l) => void (handlers[e] = l),
      exit: (c) => void exits.push(c),
    });
    const cause = new Error('inner postgres://app:fake-pw-qa@db/app');
    const err = Object.assign(new Error('outer sk-ant-fakeQaKey', { cause }), {
      password: FAKE,
      url: 'postgres://app:fake-pw-qa2@db/app',
    });
    handlers['unhandledRejection']?.(err);
    const out = m.lines.join('');
    for (const s of ['fake-pw-qa', 'fake-pw-qa2', 'sk-ant-fakeQaKey', FAKE]) {
      expect(out).not.toContain(s);
    }
    expect(exits).toEqual([1]);
  });
});
