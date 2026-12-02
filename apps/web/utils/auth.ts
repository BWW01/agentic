// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.
import { CLIENT_ERROR_CODES, isApiError } from './api-client';

// Client-side copy of the auth contract in `@agent-studio/shared` (src/auth.ts, errors.ts): this
// directory may only import itself (test/pure-utils.test.ts), so the shared Zod schemas cannot
// be used here. test/auth-contract.test.ts checks at compile time that the copy stays
// assignable to the shared types.
/** `POST /auth/login` body. */
export interface LoginRequest {
  password: string;
}
/** `GET /auth/me` 200 body (the shared `AuthStatus`, narrowed to a live session). */
export interface MeResponse {
  authenticated: true;
}
/** Error codes of the auth routes (SPEC 6 error format). */
export const AUTH_ERROR_CODES = {
  invalidCredentials: 'INVALID_CREDENTIALS',
  rateLimited: 'RATE_LIMITED',
  unauthenticated: 'UNAUTHENTICATED',
} as const;
// End of the T5 contract copy.

export function isMeResponse(value: unknown): value is MeResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { authenticated?: unknown }).authenticated === true
  );
}

/** `unknown`: not checked yet in this page load. Never persisted (no storage, ADR 0007). */
export type AuthState = 'unknown' | 'authenticated' | 'anonymous';

export const LOGIN_ROUTE = '/login';
export const HOME_ROUTE = '/';

/**
 * Route guard decision: the target path to redirect to, or null to let the navigation through.
 * Every page except `/login` needs a session (deny by default); a logged-in user skips `/login`.
 */
export function authRedirect(toPath: string, state: Exclude<AuthState, 'unknown'>): string | null {
  const isLogin = toPath === LOGIN_ROUTE || toPath === `${LOGIN_ROUTE}/`;
  if (isLogin) return state === 'authenticated' ? HOME_ROUTE : null;
  return state === 'authenticated' ? null : LOGIN_ROUTE;
}

/**
 * True when a failed api call means the server could not be reached: no response at all, a
 * proxy's 502/503/504 page, or a 503 from the api itself. `/login` then says so up front.
 */
export function isServerUnreachable(error: unknown): boolean {
  if (!isApiError(error)) return false;
  return (
    error.code === CLIENT_ERROR_CODES.network ||
    error.code === CLIENT_ERROR_CODES.unavailable ||
    error.status === 503
  );
}

export const SERVER_UNREACHABLE_MESSAGE = 'A szerver nem érhető el. Próbáld újra később.';

/** The Hungarian message shown on the login page for a failed `POST /auth/login`. */
export function loginErrorMessage(error: unknown): string {
  if (!isApiError(error)) return 'Váratlan hiba történt. Próbáld újra.';
  if (error.code === AUTH_ERROR_CODES.invalidCredentials || error.status === 401) {
    return 'Hibás jelszó';
  }
  if (error.code === AUTH_ERROR_CODES.rateLimited || error.status === 429) {
    const wait =
      error.retryAfterSeconds !== null && error.retryAfterSeconds > 0
        ? `Próbáld újra ${error.retryAfterSeconds} másodperc múlva.`
        : 'Várj egy percet, és próbáld újra.';
    return `Túl sok sikertelen próbálkozás. ${wait}`;
  }
  if (error.status === 400) return 'Add meg a jelszót (legfeljebb 1024 karakter).';
  if (error.code === CLIENT_ERROR_CODES.network || error.code === CLIENT_ERROR_CODES.unavailable) {
    return SERVER_UNREACHABLE_MESSAGE;
  }
  return 'Váratlan hiba történt. Próbáld újra.';
}
