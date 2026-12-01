import { useState } from '#imports';
import type { AuthState } from '~/utils/auth';

/** In-memory only: the session itself is the HttpOnly `as_session` cookie (ADR 0007). */
export function useAuthState() {
  return useState<AuthState>('auth-state', () => 'unknown');
}
