import { describe, expect, test } from 'bun:test';
import {
  API_ERROR_CODES,
  authStatusSchema,
  errorCodeSchema,
  loginRequestSchema,
  SESSION_COOKIE_NAME,
} from '../src/index.ts';

describe('auth schemas (ADR 0007)', () => {
  test('login password: a non-empty string of at most 1024 characters', () => {
    expect(loginRequestSchema.safeParse({ password: 'x' }).success).toBe(true);
    expect(loginRequestSchema.safeParse({ password: 'a'.repeat(1024) }).success).toBe(true);
    for (const body of [{}, { password: '' }, { password: 'a'.repeat(1025) }, { password: 1 }]) {
      expect(loginRequestSchema.safeParse(body).success).toBe(false);
    }
  });

  test('auth status and cookie name', () => {
    expect(authStatusSchema.parse({ authenticated: true })).toEqual({ authenticated: true });
    expect(authStatusSchema.safeParse({ authenticated: true, extra: 1 }).success).toBe(false);
    expect(SESSION_COOKIE_NAME).toBe('as_session');
  });

  test('every listed error code is UPPER_SNAKE_CASE and unique (ADR 0009)', () => {
    for (const code of API_ERROR_CODES) expect(errorCodeSchema.parse(code)).toBe(code);
    expect(new Set(API_ERROR_CODES).size).toBe(API_ERROR_CODES.length);
  });
});
