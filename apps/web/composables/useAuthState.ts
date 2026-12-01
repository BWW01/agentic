import { useState } from '#imports';
import type { AuthState } from '~/utils/auth';

/** In-memory only: the session itself is the HttpOnly `as_session` cookie (ADR 0007). */
export function useAuthState() {
  return useState<AuthState>('auth-state', () => 'unknown');
}

/**
 * Set when the last `/auth/me` check could not reach the server (network error, 502/503/504);
 * `/login` then shows "A szerver nem érhető el". The auth state itself stays `anonymous`.
 */
export function useServerUnreachable() {
  return useState<boolean>('auth-server-unreachable', () => false);
}
