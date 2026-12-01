import { Hono } from 'hono';
import { deleteCookie, setSignedCookie } from 'hono/cookie';
import type { CookieOptions } from 'hono/utils/cookie';
import { apiError, loginRequestSchema, SESSION_COOKIE_NAME } from '@agent-studio/shared';
import type { AuthStatus, Logger } from '@agent-studio/shared';
import { sessionTokenOf } from '../auth/middleware.ts';
import type { LoginRateLimiter } from '../auth/rate-limit.ts';
import { SESSION_TTL_MS } from '../auth/session.ts';
import type { SessionService } from '../auth/session.ts';
import { clientErrorFor, parseJsonBody } from '../middleware/error.ts';

export const INVALID_CREDENTIALS_MESSAGE = 'Hibás jelszó';

export type VerifyPassword = (password: string, hash: string) => Promise<boolean>;

export interface AuthRouteDeps {
  passwordHash: string;
  sessionSecret: string;
  cookieSecure: boolean;
  sessions: SessionService;
  rateLimiter: LoginRateLimiter;
  verifyPassword: VerifyPassword;
  logger: Logger;
  clock: () => Date;
}

/**
 * `Bun.password.verify` (argon2, inferred from the hash). It throws on a malformed hash; the
 * error is replaced, without `cause`, by a fixed one so nothing from the hash reaches a log.
 */
export const bunVerifyPassword: VerifyPassword = async (password, hash) => {
  try {
    return await Bun.password.verify(password, hash);
  } catch {
    throw new Error('password verification failed (malformed ADMIN_PASSWORD_HASH?)');
  }
};

const AUTHENTICATED: AuthStatus = { authenticated: true };

/**
 * `/auth/*` (SPEC 6., ADR 0007). Bodies are read only through `parseJsonBody`. The password,
 * the hash, the token and the cookie are never logged, under any name.
 */
export function createAuthRoutes(deps: AuthRouteDeps): Hono {
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: 'Strict',
    path: '/',
    secure: deps.cookieSecure,
  };
  const routes = new Hono();

  routes.post('/login', async (c) => {
    const { password } = await parseJsonBody(c, loginRequestSchema);
    const attempt = deps.rateLimiter.tryAttempt(deps.clock());
    if (!attempt.allowed) {
      const { code, message } = clientErrorFor(429);
      return c.json(apiError(code, message), 429, {
        'Retry-After': String(attempt.retryAfterSeconds),
      });
    }
    if (!(await deps.verifyPassword(password, deps.passwordHash))) {
      deps.logger.warn('login failed: invalid credentials');
      return c.json(apiError('INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE), 401);
    }
    deps.rateLimiter.succeeded();
    const { token } = await deps.sessions.create();
    await setSignedCookie(c, SESSION_COOKIE_NAME, token, deps.sessionSecret, {
      ...cookieOptions,
      maxAge: SESSION_TTL_MS / 1000,
    });
    deps.logger.info('login succeeded');
    return c.json(AUTHENTICATED);
  });

  // Reached only with a valid session (`requireSession`).
  routes.get('/me', (c) => c.json(AUTHENTICATED));

  routes.post('/logout', async (c) => {
    const token = await sessionTokenOf(c, deps.sessionSecret);
    if (token !== null) await deps.sessions.revoke(token);
    deleteCookie(c, SESSION_COOKIE_NAME, cookieOptions);
    return c.json({ authenticated: false } satisfies AuthStatus);
  });

  return routes;
}
