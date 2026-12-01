import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Logger } from '@agent-studio/shared';
import { requireSession, sameOriginOnly } from './auth/middleware.ts';
import { LoginRateLimiter } from './auth/rate-limit.ts';
import type { SessionRepository } from './auth/repository.ts';
import { createSessionService } from './auth/session.ts';
import type { HealthRepository } from './health/repository.ts';
import { createErrorHandler, normalizeThrown, notFoundHandler } from './middleware/error.ts';
import { bunVerifyPassword, createAuthRoutes } from './routes/auth.ts';
import type { VerifyPassword } from './routes/auth.ts';
import { createHealthHandler } from './routes/health.ts';

export const DEFAULT_HEALTH_TIMEOUT_MS = 3000;
/** Request body limit for every route (Bun's own default would be 128 MiB). */
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

/** Login and sessions (ADR 0007); the values come from the validated env. */
export interface AuthDeps {
  /** `ADMIN_PASSWORD_HASH` (argon2 PHC string). */
  passwordHash: string;
  /** `SESSION_SECRET`: the cookie signing key. */
  sessionSecret: string;
  /** `COOKIE_SECURE`. */
  cookieSecure: boolean;
  sessionRepository: SessionRepository;
  /** Defaults to `Bun.password.verify`. */
  verifyPassword?: VerifyPassword;
  /** Defaults to a fresh {@link LoginRateLimiter} (5 failures per minute). */
  rateLimiter?: LoginRateLimiter;
}

export interface AppDeps {
  healthRepository: HealthRepository;
  auth: AuthDeps;
  logger: Logger;
  /** Defaults to the system clock. */
  clock?: () => Date;
  /** Defaults to {@link DEFAULT_HEALTH_TIMEOUT_MS}. */
  healthTimeoutMs?: number;
  /** Defaults to {@link DEFAULT_MAX_BODY_BYTES}. */
  maxBodyBytes?: number;
}

/** Builds the api with injected dependencies; `index.ts` only wires and starts it. */
export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.use(normalizeThrown);
  // Over the limit: `HTTPException(413)`, mapped to 413 `PAYLOAD_TOO_LARGE` by the error handler.
  // Requests without a body (GET) pass; a declared `Content-Length` is rejected before reading.
  app.use(bodyLimit({ maxSize: deps.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES }));
  const clock = deps.clock ?? (() => new Date());
  const sessions = createSessionService({ repository: deps.auth.sessionRepository, clock });
  // CSRF, then default deny: routes added later (even after `createApp`) are protected too.
  app.use(sameOriginOnly);
  app.use(requireSession({ sessions, sessionSecret: deps.auth.sessionSecret }));
  app.route(
    '/auth',
    createAuthRoutes({
      passwordHash: deps.auth.passwordHash,
      sessionSecret: deps.auth.sessionSecret,
      cookieSecure: deps.auth.cookieSecure,
      sessions,
      rateLimiter: deps.auth.rateLimiter ?? new LoginRateLimiter(),
      verifyPassword: deps.auth.verifyPassword ?? bunVerifyPassword,
      logger: deps.logger,
      clock,
    }),
  );
  app.get(
    '/health',
    createHealthHandler({
      repository: deps.healthRepository,
      logger: deps.logger,
      clock,
      timeoutMs: deps.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
    }),
  );
  app.notFound(notFoundHandler);
  app.onError(createErrorHandler(deps.logger));
  return app;
}
