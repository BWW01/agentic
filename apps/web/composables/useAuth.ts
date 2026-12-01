import { navigateTo } from '#imports';
import { isApiError, LOGIN_PATH } from '~/utils/api-client';
import { type AuthState, HOME_ROUTE, isMeResponse, LOGIN_ROUTE } from '~/utils/auth';
import { useApi } from './useApi';
import { useAuthState } from './useAuthState';

export function useAuth() {
  const state = useAuthState();
  const api = useApi({ redirectOnUnauthorized: false });

  /** `GET /auth/me`. Any failure other than 401 also counts as anonymous (deny by default). */
  async function refresh(): Promise<Exclude<AuthState, 'unknown'>> {
    try {
      const body = await api.request('/auth/me');
      state.value = isMeResponse(body) ? 'authenticated' : 'anonymous';
    } catch {
      state.value = 'anonymous';
    }
    return state.value;
  }

  /** Rejects with an ApiError on failure; the password is neither stored nor logged. */
  async function login(password: string): Promise<void> {
    await api.request(LOGIN_PATH, { method: 'POST', body: { password } });
    state.value = 'authenticated';
    await navigateTo(HOME_ROUTE);
  }

  /** Rejects if the api could not end the session; a 401 means it is already gone. */
  async function logout(): Promise<void> {
    try {
      await api.request('/auth/logout', { method: 'POST' });
    } catch (error) {
      if (!isApiError(error) || error.status !== 401) throw error;
    }
    state.value = 'anonymous';
    await navigateTo(LOGIN_ROUTE);
  }

  return { state, refresh, login, logout };
}
