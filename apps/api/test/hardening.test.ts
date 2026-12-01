import { describe, expect, test } from 'bun:test';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { z } from 'zod';
import { errorResponseSchema } from '@agent-studio/shared';
import { createApp, DEFAULT_MAX_BODY_BYTES } from '../src/app.ts';
import {
  INTERNAL_MESSAGE,
  INVALID_JSON_MESSAGE,
  parseJsonBody,
  VALIDATION_MESSAGE,
} from '../src/middleware/error.ts';
import { fakeHealthRepository, memoryLogger, testAuth, withSession } from './helpers.ts';

// Obviously fake values only.
const FAKE_TOKEN = 'hunter2fakeT5a';
const MAX = 64;

/** The real app plus test-only routes (T5a adds no production route that reads a body). */
function testApp() {
  const mem = memoryLogger();
  const { auth, cookie } = testAuth();
  const app = createApp({
    healthRepository: fakeHealthRepository({}),
    auth,
    logger: mem.logger,
    maxBodyBytes: MAX,
  });
  const loginLike = z.strictObject({ password: z.string().min(1) });
  app.post('/json', async (c) => c.json(await parseJsonBody(c, loginLike)));
  app.post('/echo', async (c) => c.text(await c.req.text()));
  app.get('/internal-zod', () => {
    // e.g. a DB row or a config value failing an internal schema
    z.object({ masterKey: z.string().length(44, 'MASTER_KEY must be 32 bytes base64') }).parse({
      masterKey: 'short',
    });
    return new Response('unreachable');
  });
  app.get('/http/:status', (c) => {
    const status = Number(c.req.param('status')) as ContentfulStatusCode;
    throw new HTTPException(status, {
      message: `exception text ${FAKE_TOKEN}`,
      res: new Response(`custom body ${FAKE_TOKEN}`, { status }),
    });
  });
  return { app: withSession(app, cookie), mem };
}

async function errorOf(res: Response) {
  expect(res.headers.get('content-type')).toContain('application/json');
  const text = await res.text();
  return { text, body: errorResponseSchema.parse(JSON.parse(text)) };
}

function post(body: RequestInit['body'], headers: Record<string, string> = {}) {
  return { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers } };
}

describe('malformed JSON body (T4 security 2.)', () => {
  test.each([
    `{"password": ${FAKE_TOKEN}}`,
    `{${FAKE_TOKEN}`,
    `${FAKE_TOKEN}`,
    `{"password": "x", ${FAKE_TOKEN}: 1}`,
    '',
  ])(
    '%j is 400 VALIDATION_ERROR, the parser text is in neither the response nor the log',
    async (raw) => {
      const { app, mem } = testApp();
      const res = await app.request('/json', post(raw));
      expect(res.status).toBe(400);
      const { text, body } = await errorOf(res);
      expect(body).toEqual({ error: { code: 'VALIDATION_ERROR', message: INVALID_JSON_MESSAGE } });
      expect(text).not.toContain(FAKE_TOKEN);
      expect(text).not.toContain('Unexpected');
      expect(mem.lines.join('')).not.toContain(FAKE_TOKEN);
      expect(mem.lines).toHaveLength(0);
    },
  );

  test('valid JSON that fails the schema is 400 with details, without the input values', async () => {
    const { app, mem } = testApp();
    const res = await app.request('/json', post(JSON.stringify({ password: '' })));
    expect(res.status).toBe(400);
    const { body } = await errorOf(res);
    expect(body.error).toMatchObject({ code: 'VALIDATION_ERROR', message: VALIDATION_MESSAGE });
    expect(body.error.details).toEqual([
      { path: ['password'], code: 'too_small', message: expect.any(String) },
    ]);
    expect(mem.lines).toHaveLength(0);
  });

  test('a valid body passes through parseJsonBody', async () => {
    const { app } = testApp();
    const res = await app.request('/json', post(JSON.stringify({ password: 'ok' })));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ password: 'ok' });
  });
});

describe('only request validation gives 400 (T4 security 3.)', () => {
  test('an internal ZodError is 500 INTERNAL without details, and logged', async () => {
    const { app, mem } = testApp();
    const res = await app.request('/internal-zod');
    expect(res.status).toBe(500);
    const { text, body } = await errorOf(res);
    expect(body).toEqual({ error: { code: 'INTERNAL', message: INTERNAL_MESSAGE } });
    expect(text).not.toContain('MASTER_KEY');
    expect(text).not.toContain('masterKey');
    expect(mem.records()).toHaveLength(1);
    expect(mem.records()[0]).toMatchObject({ level: 'error', msg: 'unhandled error' });
  });
});

describe('HTTPException mapping', () => {
  test.each([
    [400, 'VALIDATION_ERROR'],
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'BAD_REQUEST'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [429, 'RATE_LIMITED'],
  ])(
    '%d keeps its status as %s, without its message or response, and is not logged',
    async (status, code) => {
      const { app, mem } = testApp();
      const res = await app.request(`/http/${status}`);
      expect(res.status).toBe(status);
      const { text, body } = await errorOf(res);
      expect(body.error.code).toBe(code);
      expect(body.error).not.toHaveProperty('details');
      expect(text).not.toContain(FAKE_TOKEN);
      expect(mem.lines).toHaveLength(0);
    },
  );

  test.each([500, 503])(
    'a %d HTTPException is 500 INTERNAL and logged as an error',
    async (status) => {
      const { app, mem } = testApp();
      const res = await app.request(`/http/${status}`);
      expect(res.status).toBe(500);
      const { text, body } = await errorOf(res);
      expect(body.error.code).toBe('INTERNAL');
      expect(text).not.toContain(FAKE_TOKEN);
      expect(mem.records()).toHaveLength(1);
      expect(mem.records()[0]).toMatchObject({ level: 'error' });
    },
  );
});

describe('request body limit', () => {
  test('the default limit is 1 MiB', () => {
    expect(DEFAULT_MAX_BODY_BYTES).toBe(1024 * 1024);
  });

  test('a body at the limit passes unchanged', async () => {
    const { app } = testApp();
    const body = 'a'.repeat(MAX);
    const res = await app.request('/echo', post(body));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe(body);
  });

  test('a declared Content-Length over the limit is 413 PAYLOAD_TOO_LARGE before reading', async () => {
    const { app, mem } = testApp();
    const body = 'a'.repeat(MAX + 1);
    const res = await app.request('/echo', post(body, { 'content-length': String(body.length) }));
    expect(res.status).toBe(413);
    const { body: error } = await errorOf(res);
    expect(error).toEqual({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'A kérés törzse túl nagy' },
    });
    expect(mem.lines).toHaveLength(0);
  });

  test('a streamed body without Content-Length over the limit is 413 too', async () => {
    const { app } = testApp();
    const chunk = new TextEncoder().encode('a'.repeat(40));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.enqueue(chunk);
        controller.close();
      },
    });
    const req = new Request('http://localhost/echo', { method: 'POST', body: stream });
    expect(req.headers.has('content-length')).toBe(false);
    const res = await app.request(req);
    expect(res.status).toBe(413);
    expect((await errorOf(res)).body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  test('the limit applies to the JSON helper and to every non-GET method', async () => {
    const { app } = testApp();
    const big = JSON.stringify({ password: 'a'.repeat(MAX) });
    expect((await app.request('/json', post(big))).status).toBe(413);
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const res = await app.request('/echo', { method, body: 'a'.repeat(MAX + 1) });
      expect(res.status).toBe(413);
    }
  });

  test('GET requests without a body are not affected', async () => {
    const { app } = testApp();
    expect((await app.request('/health')).status).toBe(200);
  });
});
