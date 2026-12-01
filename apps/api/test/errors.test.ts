import { describe, expect, test } from 'bun:test';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { errorResponseSchema } from '@agent-studio/shared';
import { createApp } from '../src/app.ts';
import {
  INTERNAL_MESSAGE,
  NOT_FOUND_MESSAGE,
  parseJsonBody,
  VALIDATION_MESSAGE,
} from '../src/middleware/error.ts';
import { fakeHealthRepository, memoryLogger, testAuth, withSession } from './helpers.ts';

// Synthetic values only.
const SECRET = 'synthetic-secret-value-123';

/** The real app plus a few test-only routes that throw (added after `createApp`). */
function appWithThrowingRoutes() {
  const mem = memoryLogger();
  const { auth, cookie } = testAuth();
  const app = createApp({ healthRepository: fakeHealthRepository({}), auth, logger: mem.logger });
  app.get('/boom', () => {
    throw new Error(`database password is ${SECRET}`);
  });
  app.get('/boom-async', async () => {
    await Promise.resolve();
    throw new TypeError('async failure');
  });
  app.get('/throw-string', () => {
    throw SECRET;
  });
  app.post('/validate', async (c) => {
    const schema = z.object({ name: z.string().min(1), tags: z.array(z.string()) });
    return c.json(await parseJsonBody(c, schema));
  });
  app.get('/http-exception', () => {
    throw new HTTPException(403, { message: SECRET });
  });
  return { app: withSession(app, cookie), mem };
}

async function errorBody(res: Response) {
  expect(res.headers.get('content-type')).toContain('application/json');
  const text = await res.text();
  return { text, body: errorResponseSchema.parse(JSON.parse(text)) };
}

describe('error handling (SPEC 6. error format)', () => {
  test('an unknown route is 404 NOT_FOUND', async () => {
    const { app } = appWithThrowingRoutes();
    for (const [path, method] of [
      ['/nope', 'GET'],
      ['/health/', 'GET'],
      ['/health', 'POST'],
      ['/', 'DELETE'],
    ] as const) {
      const res = await app.request(path, { method });
      expect(res.status).toBe(404);
      const { body } = await errorBody(res);
      expect(body).toEqual({ error: { code: 'NOT_FOUND', message: NOT_FOUND_MESSAGE } });
    }
  });

  test.each(['/boom', '/boom-async'])(
    'an unhandled error in %s is 500 INTERNAL without error text or stack',
    async (path) => {
      const { app, mem } = appWithThrowingRoutes();
      const res = await app.request(`${path}?q=1`);
      expect(res.status).toBe(500);
      const { text, body } = await errorBody(res);
      expect(body).toEqual({ error: { code: 'INTERNAL', message: INTERNAL_MESSAGE } });
      expect(text).not.toContain(SECRET);
      expect(text).not.toContain('failure');
      expect(text).not.toContain('at ');
      expect(text).not.toContain('.ts');

      // Logged once, with the URL in the `url` field and the error serialized.
      const records = mem.records();
      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({
        level: 'error',
        msg: 'unhandled error',
        method: 'GET',
        url: `http://localhost${path}?q=1`,
        err: { type: expect.any(String), stack: expect.any(String) },
      });
      expect(records[0]).not.toHaveProperty('path');
    },
  );

  test('a thrown non-Error value is 500 INTERNAL too, and the value is not logged', async () => {
    const { app, mem } = appWithThrowingRoutes();
    const res = await app.request('/throw-string');
    expect(res.status).toBe(500);
    const { text, body } = await errorBody(res);
    expect(body.error.code).toBe('INTERNAL');
    expect(text).not.toContain(SECRET);
    expect(mem.lines.join('')).not.toContain(SECRET);
    expect(mem.records()[0]).toMatchObject({ msg: 'unhandled error' });
  });

  test('a request validation error is 400 VALIDATION_ERROR with issue details (no input values)', async () => {
    const { app, mem } = appWithThrowingRoutes();
    const res = await app.request('/validate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '', tags: ['ok', 42], password: SECRET }),
    });
    expect(res.status).toBe(400);
    const { text, body } = await errorBody(res);
    expect(body).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: VALIDATION_MESSAGE,
        details: [
          { path: ['name'], code: 'too_small', message: expect.any(String) },
          { path: ['tags', 1], code: 'invalid_type', message: expect.any(String) },
        ],
      },
    });
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('42');
    // A client error is not logged as an unhandled error.
    expect(mem.lines).toHaveLength(0);
  });

  // T5a: mapped by its status (the full table is in hardening.test.ts).
  test('a Hono HTTPException keeps its 4xx status, without its message and without a log', async () => {
    const { app, mem } = appWithThrowingRoutes();
    const res = await app.request('/http-exception');
    expect(res.status).toBe(403);
    const { text, body } = await errorBody(res);
    expect(body.error.code).toBe('FORBIDDEN');
    expect(text).not.toContain(SECRET);
    expect(mem.lines).toHaveLength(0);
  });

  test('sensitive query parameters in a logged URL are redacted', async () => {
    const { app, mem } = appWithThrowingRoutes();
    await app.request(`/boom?token=${SECRET}`);
    const raw = mem.lines.join('');
    expect(raw).toContain('"url":"http://localhost/boom?token=');
    // The error message itself contains the value, so check the url field specifically.
    expect(String(mem.records()[0]?.url)).not.toContain(SECRET);
  });
});
