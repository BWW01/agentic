import { healthResponseSchema, type HealthResponse } from '@agent-studio/shared/health';
import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import { CLIENT_ERROR_CODES, isApiError } from '~/utils/api-client';
import { fetchHealth } from '~/utils/health-fetch';
import { createPoller } from '~/utils/poller';
import { useApi } from './useApi';

/**
 * With the runner's 15 s stale threshold (ADR 0005) a stopped runner shows in the UI within
 * about 20 s at worst.
 */
export const HEALTH_REFRESH_MS = 5_000;
/** Below the interval, so a hanging request ends (as "unavailable") before the next tick. */
export const HEALTH_TIMEOUT_MS = 4_000;

function parseHealth(body: unknown): HealthResponse | null {
  const result = healthResponseSchema.safeParse(body);
  return result.success ? result.data : null;
}

/**
 * `/api/health`, refreshed every 5 s while the calling component is mounted.
 * `error` is set when the last refresh failed; `data` then keeps the last good response.
 */
export function useHealth() {
  const api = useApi();
  const data = shallowRef<HealthResponse | null>(null);
  const error = ref<'unavailable' | 'invalid' | null>(null);
  const loading = ref(true);

  async function refresh(signal?: AbortSignal) {
    try {
      data.value = await fetchHealth(api, parseHealth, signal);
      error.value = null;
    } catch (err) {
      const invalid = isApiError(err) && err.code === CLIENT_ERROR_CODES.invalidResponse;
      error.value = invalid ? 'invalid' : 'unavailable';
    } finally {
      loading.value = false;
    }
  }

  const poller = createPoller(refresh, HEALTH_REFRESH_MS, { timeoutMs: HEALTH_TIMEOUT_MS });
  onMounted(() => poller.start());
  onBeforeUnmount(() => poller.stop());

  return { data, error, loading, refresh };
}
