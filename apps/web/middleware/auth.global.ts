import { defineNuxtRouteMiddleware, navigateTo } from '#imports';
import { authRedirect } from '~/utils/auth';
import { useAuth } from '~/composables/useAuth';

// Every page except /login needs a session (deny by default, ADR 0007). The api enforces it
// anyway; this only keeps the UI consistent. `/auth/me` is asked once per page load.
export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuth();
  const state = auth.state.value === 'unknown' ? await auth.refresh() : auth.state.value;
  const target = authRedirect(to.path, state);
  if (target !== null && target !== to.path) return navigateTo(target, { replace: true });
});
