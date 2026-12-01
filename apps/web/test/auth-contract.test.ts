import { describe, expect, test } from 'bun:test';
import {
  API_ERROR_CODES,
  type ApiErrorCode,
  type AuthStatus,
  authStatusSchema,
  type LoginRequest as SharedLoginRequest,
  loginRequestSchema,
} from '@agent-studio/shared';
import { AUTH_ERROR_CODES, isMeResponse, type LoginRequest, type MeResponse } from '../utils/auth';

// Compile-time checks (`bun run typecheck`, tsconfig.test.json): `utils/auth.ts` keeps a copy
// of the shared auth contract, and these fail to compile when the two drift apart.
type Assert<T extends true> = T;
type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type AuthErrorCode = (typeof AUTH_ERROR_CODES)[keyof typeof AUTH_ERROR_CODES];

type _LoginRequestMatches = Assert<Equals<LoginRequest, SharedLoginRequest>>;
type _MeResponseIsAuthStatus = Assert<MeResponse extends AuthStatus ? true : false>;
type _AuthErrorCodesAreApiErrorCodes = Assert<AuthErrorCode extends ApiErrorCode ? true : false>;

describe('client auth contract copy matches @agent-studio/shared', () => {
  test('every client auth error code is an api error code', () => {
    for (const code of Object.values(AUTH_ERROR_CODES)) {
      expect(API_ERROR_CODES as readonly string[]).toContain(code);
    }
  });

  test('a body the shared schema accepts as a live session is a MeResponse', () => {
    const body = authStatusSchema.parse({ authenticated: true });
    expect(isMeResponse(body)).toBe(true);
    expect(isMeResponse(authStatusSchema.parse({ authenticated: false }))).toBe(false);
  });

  test('a client LoginRequest is a valid shared login body', () => {
    const request: LoginRequest = { password: 'fake-login-pw' };
    expect(loginRequestSchema.parse(request)).toEqual(request);
  });
});
