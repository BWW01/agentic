import type { Context, MiddlewareHandler } from 'hono';
import { getSignedCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import { SESSION_COOKIE_NAME } from '@agent-studio/shared';
import type { SessionService } from './session.ts';

const SAFE_METHOD = /^(GET|HEAD|OPTIONS)$/;

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

/**
 * CSRF (ADR 0007), on top of `SameSite=Strict`: a non-GET request is 403 if the browser marks
 * it as not same-origin. Hono's `csrf` middleware only checks form-like content types, so this
 * is hand-written and applies to every content type:
 * - `Sec-Fetch-Site`, when present, must be `same-origin`;
 * - `Origin`, when present, must have the request's own host (`null` is rejected). The host,
 *   not the full origin, is compared: Caddy and the Nuxt dev proxy keep the `Host` header,
 *   but a TLS-terminating proxy would change the scheme;
 * - a request with neither header is not from a browser (e.g. curl) and is allowed.
 */
export const sameOriginOnly: MiddlewareHandler = async (c, next) => {
  if (!SAFE_METHOD.test(c.req.method)) {
    const site = c.req.header('sec-fetch-site');
    const origin = c.req.header('origin');
    const ownHost = new URL(c.req.url).host;
    if (
      (site !== undefined && site !== 'same-origin') ||
      (origin !== undefined && hostOf(origin) !== ownHost)
    ) {
      throw new HTTPException(403);
    }
  }
  await next();
};

/** Routes reachable without a session; everything else is denied by default (ADR 0007). */
export function isPublicRoute(method: string, path: string): boolean {
  if (path === '/health') return method === 'GET' || method === 'HEAD';
  return path === '/auth/login' && method === 'POST';
}

/** The raw session token from the signed cookie; `null` if missing, unsigned or tampered. */
export async function sessionTokenOf(c: Context, secret: string): Promise<string | null> {
  const token = await getSignedCookie(c, secret, SESSION_COOKIE_NAME);
  return typeof token === 'string' && token !== '' ? token : null;
}

/** Default deny: every non-public route needs a valid session, otherwise 401. Logs nothing. */
export function requireSession(deps: {
  sessions: SessionService;
  sessionSecret: string;
}): MiddlewareHandler {
  return async (c, next) => {
    if (!isPublicRoute(c.req.method, c.req.path)) {
      const token = await sessionTokenOf(c, deps.sessionSecret);
      if (token === null || !(await deps.sessions.isValid(token))) {
        throw new HTTPException(401);
      }
    }
    await next();
  };
}
