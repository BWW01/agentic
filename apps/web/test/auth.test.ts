import { describe, expect, test } from 'bun:test';
import { ApiError, CLIENT_ERROR_CODES } from '../utils/api-client';
import { authRedirect, isMeResponse, isServerUnreachable, loginErrorMessage } from '../utils/auth';

const apiError = (status: number, code: string, retryAfterSeconds: number | null = null) =>
  new ApiError({ status, code, message: 'm', retryAfterSeconds });

describe('authRedirect', () => {
  test('anonymous users are sent to /login from every other page', () => {
    for (const path of ['/', '/settings', '/agents/1', '/unknown']) {
      expect(authRedirect(path, 'anonymous')).toBe('/login');
    }
  });

  test('anonymous users may open /login', () => {
    expect(authRedirect('/login', 'anonymous')).toBeNull();
    expect(authRedirect('/login/', 'anonymous')).toBeNull();
  });

  test('authenticated users pass, except /login which goes home', () => {
    expect(authRedirect('/', 'authenticated')).toBeNull();
    expect(authRedirect('/settings', 'authenticated')).toBeNull();
    expect(authRedirect('/login', 'authenticated')).toBe('/');
  });

  test('a look-alike path is still protected', () => {
    expect(authRedirect('/login-old', 'anonymous')).toBe('/login');
  });
});

describe('isMeResponse', () => {
  test('only { authenticated: true } counts', () => {
    expect(isMeResponse({ authenticated: true })).toBe(true);
    expect(isMeResponse({ authenticated: 'true' })).toBe(false);
    expect(isMeResponse({ authenticated: false })).toBe(false);
    expect(isMeResponse(null)).toBe(false);
    expect(isMeResponse('authenticated')).toBe(false);
  });
});

describe('loginErrorMessage', () => {
  test('wrong password', () => {
    expect(loginErrorMessage(apiError(401, 'INVALID_CREDENTIALS'))).toBe('Hibás jelszó');
    expect(loginErrorMessage(apiError(401, 'HTTP_ERROR'))).toBe('Hibás jelszó');
  });

  test('rate limited, with and without Retry-After', () => {
    expect(loginErrorMessage(apiError(429, 'RATE_LIMITED'))).toBe(
      'Túl sok sikertelen próbálkozás. Várj egy percet, és próbáld újra.',
    );
    expect(loginErrorMessage(apiError(429, 'HTTP_ERROR', 30))).toBe(
      'Túl sok sikertelen próbálkozás. Próbáld újra 30 másodperc múlva.',
    );
  });

  test('validation error', () => {
    expect(loginErrorMessage(apiError(400, 'VALIDATION_ERROR'))).toBe(
      'Add meg a jelszót (legfeljebb 1024 karakter).',
    );
  });

  test('api down or no network', () => {
    const down = 'A szerver nem érhető el. Próbáld újra később.';
    expect(loginErrorMessage(apiError(503, CLIENT_ERROR_CODES.unavailable))).toBe(down);
    expect(loginErrorMessage(apiError(0, CLIENT_ERROR_CODES.network))).toBe(down);
  });

  test('anything else', () => {
    const other = 'Váratlan hiba történt. Próbáld újra.';
    expect(loginErrorMessage(apiError(500, 'INTERNAL_ERROR'))).toBe(other);
    expect(loginErrorMessage(new Error('boom'))).toBe(other);
    expect(loginErrorMessage(undefined)).toBe(other);
  });
});

describe('isServerUnreachable (the /auth/me check on /login)', () => {
  test('network errors, proxy 502/503/504 and an api 503 count', () => {
    expect(isServerUnreachable(apiError(0, CLIENT_ERROR_CODES.network))).toBe(true);
    expect(isServerUnreachable(apiError(502, CLIENT_ERROR_CODES.unavailable))).toBe(true);
    expect(isServerUnreachable(apiError(504, CLIENT_ERROR_CODES.unavailable))).toBe(true);
    expect(isServerUnreachable(apiError(503, 'INTERNAL'))).toBe(true);
  });

  test('a reachable server answering with an error does not', () => {
    expect(isServerUnreachable(apiError(401, 'UNAUTHENTICATED'))).toBe(false);
    expect(isServerUnreachable(apiError(500, 'INTERNAL'))).toBe(false);
    expect(isServerUnreachable(apiError(200, CLIENT_ERROR_CODES.invalidResponse))).toBe(false);
    expect(isServerUnreachable(new Error('x'))).toBe(false);
  });
});
