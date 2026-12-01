import { navigateTo, useRouter } from '#imports';
import { type ApiClient, createApiClient } from '~/utils/api-client';
import { LOGIN_ROUTE } from '~/utils/auth';
import { useAuthState } from './useAuthState';

export interface UseApiOptions {
  /**
   * On a 401 (outside of the login call) reset the auth state and go to `/login`, because the
   * session is gone. Default true; `useAuth` turns it off, its callers handle 401 themselves.
   */
  redirectOnUnauthorized?: boolean;
}

/** The same-origin `/api` client (ADR 0007). */
export function useApi({ redirectOnUnauthorized = true }: UseApiOptions = {}): ApiClient {
  const state = useAuthState();
  const router = useRouter();
  const fetchFn = (input: string, init: RequestInit) => globalThis.fetch(input, init);
  if (!redirectOnUnauthorized) return createApiClient(fetchFn);
  return createApiClient(fetchFn, {
    onUnauthorized: () => {
      state.value = 'anonymous';
      if (router.currentRoute.value.path !== LOGIN_ROUTE) void navigateTo(LOGIN_ROUTE);
    },
  });
}
