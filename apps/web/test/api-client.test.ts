import { describe, expect, test } from 'bun:test';
import { rejection } from './helpers';
import { errorResponseSchema } from '@agent-studio/shared';
import {
  ApiError,
  CLIENT_ERROR_CODES,
  createApiClient,
  type FetchLike,
  parseRetryAfter,
  readSpecError,
  toApiError,
} from '../utils/api-client';

function fakeFetch(respond: () => Response | Promise<Response>) {
  const calls: { input: string; init: RequestInit }[] = [];
  const fetchFn: FetchLike = async (input, init) => {
    calls.push({ input, init });
    return respond();
  };
  return { fetchFn, calls };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

describe('createApiClient requests', () => {
  test('uses the same-origin /api prefix with the session cookie and no body for GET', async () => {
    const { fetchFn, calls } = fakeFetch(() => json(200, { authenticated: true }));
    const body = await createApiClient(fetchFn).request('/auth/me');
    expect(body).toEqual({ authenticated: true });
    expect(calls).toEqual([
      {
        input: '/api/auth/me',
        init: {
          method: 'GET',
          headers: { accept: 'application/json' },
          credentials: 'same-origin',
        },
      },
    ]);
  });

  test('sends a JSON body for POST', async () => {
    const { fetchFn, calls } = fakeFetch(() => new Response(null, { status: 204 }));
    const body = await createApiClient(fetchFn).request('/auth/login', {
      method: 'POST',
      body: { password: 'x' },
    });
    expect(body).toBeNull();
    expect(calls[0]?.init.body).toBe(JSON.stringify({ password: 'x' }));
    expect(calls[0]?.init.headers).toEqual({
      accept: 'application/json',
      'content-type': 'application/json',
    });
  });
});

describe('createApiClient errors', () => {
  test('a SPEC 6 error body becomes a typed ApiError with its code', async () => {
    const body = { error: { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' } };
    expect(errorResponseSchema.safeParse(body).success).toBe(true);
    const { fetchFn } = fakeFetch(() => json(401, body));
    const error = await rejection(
      createApiClient(fetchFn).request('/auth/login', { method: 'POST', body: {} }),
    );
    expect(error).toBeInstanceOf(ApiError);
    expect(error.name).toBe('ApiError');
    expect(error.status).toBe(401);
    expect(error.code).toBe('INVALID_CREDENTIALS');
    expect(error.message).toBe('Invalid credentials');
    expect(error.details).toBeUndefined();
  });

  test('keeps details and Retry-After seconds', async () => {
    const body = { error: { code: 'RATE_LIMITED', message: 'Too many', details: { limit: 5 } } };
    const { fetchFn } = fakeFetch(() => json(429, body, { 'retry-after': '42' }));
    const error = await rejection(createApiClient(fetchFn).request('/auth/login'));
    expect(error.code).toBe('RATE_LIMITED');
    expect(error.details).toEqual({ limit: 5 });
    expect(error.retryAfterSeconds).toBe(42);
  });

  test('a proxy 503 with an HTML body becomes SERVICE_UNAVAILABLE', async () => {
    const { fetchFn } = fakeFetch(
      () =>
        new Response('<html>Bad gateway</html>', {
          status: 503,
          headers: { 'content-type': 'text/html' },
        }),
    );
    const error = await rejection(createApiClient(fetchFn).request('/health'));
    expect(error.status).toBe(503);
    expect(error.code).toBe(CLIENT_ERROR_CODES.unavailable);
    expect(error.body).toBeUndefined();
  });

  test('a non-SPEC JSON error keeps the parsed body and gets HTTP_ERROR', async () => {
    const { fetchFn } = fakeFetch(() => json(500, { oops: true }));
    const error = await rejection(createApiClient(fetchFn).request('/x'));
    expect(error.code).toBe(CLIENT_ERROR_CODES.http);
    expect(error.status).toBe(500);
    expect(error.body).toEqual({ oops: true });
  });

  test('a 503 health body stays available on the error', async () => {
    const health = { status: 'down' };
    const { fetchFn } = fakeFetch(() => json(503, health));
    const error = await rejection(createApiClient(fetchFn).request('/health'));
    expect(error.code).toBe(CLIENT_ERROR_CODES.unavailable);
    expect(error.body).toEqual(health);
  });

  test('a rejected fetch becomes NETWORK_ERROR with status 0 and no cause', async () => {
    const { fetchFn } = fakeFetch(() => {
      throw new TypeError('Failed to fetch /api/auth/login {"password":"x"}');
    });
    const error = await rejection(createApiClient(fetchFn).request('/auth/login'));
    expect(error.status).toBe(0);
    expect(error.code).toBe(CLIENT_ERROR_CODES.network);
    expect(error.message).not.toContain('password');
    expect(error.cause).toBeUndefined();
  });

  test('a 2xx body that is not JSON becomes INVALID_RESPONSE', async () => {
    const { fetchFn } = fakeFetch(() => new Response('<html>', { status: 200 }));
    const error = await rejection(createApiClient(fetchFn).request('/health'));
    expect(error.status).toBe(200);
    expect(error.code).toBe(CLIENT_ERROR_CODES.invalidResponse);
  });
});

describe('onUnauthorized', () => {
  test('fires on a 401 from any route but the login', async () => {
    const seen: string[] = [];
    const { fetchFn } = fakeFetch(() =>
      json(401, { error: { code: 'UNAUTHENTICATED', message: 'No session' } }),
    );
    const client = createApiClient(fetchFn, { onUnauthorized: (error) => seen.push(error.code) });
    await rejection(client.request('/auth/me'));
    await rejection(client.request('/auth/login', { method: 'POST', body: { password: 'x' } }));
    expect(seen).toEqual(['UNAUTHENTICATED']);
  });
});

describe('readSpecError', () => {
  test('accepts the SPEC shape with or without details', () => {
    const plain = { code: 'NOT_FOUND', message: 'Nope' };
    expect(readSpecError({ error: plain })).toEqual(plain);
    expect(readSpecError({ error: { ...plain, details: [1] } })).toEqual({
      ...plain,
      details: [1],
    });
  });

  test('rejects other shapes', () => {
    const bad: unknown[] = [
      null,
      'error',
      [],
      { error: 'x' },
      { error: [] },
      { error: { message: 'm' } },
    ];
    bad.push({ error: { code: 'lower', message: 'm' } }, { error: { code: 'OK', message: '' } });
    for (const body of bad) expect(readSpecError(body)).toBeNull();
  });
});

describe('parseRetryAfter / toApiError', () => {
  test('only whole seconds are read', () => {
    expect([parseRetryAfter('60'), parseRetryAfter(' 5 ')]).toEqual([60, 5]);
    for (const value of [null, '-1', '1.5', 'Wed, 21 Oct 2015 07:28:00 GMT']) {
      expect(parseRetryAfter(value)).toBeNull();
    }
  });

  test('maps statuses without a SPEC body', () => {
    expect(toApiError(503, undefined).code).toBe('SERVICE_UNAVAILABLE');
    expect(toApiError(404, undefined).code).toBe('HTTP_ERROR');
    expect(toApiError(404, undefined).message).toBe('Unexpected HTTP status 404');
  });
});
