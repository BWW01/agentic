import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { Logger } from '@agent-studio/shared';
import type { HealthRepository } from './health/repository.ts';
import { createErrorHandler, normalizeThrown, notFoundHandler } from './middleware/error.ts';
import { createHealthHandler } from './routes/health.ts';

export const DEFAULT_HEALTH_TIMEOUT_MS = 3000;
/** Request body limit for every route (Bun's own default would be 128 MiB). */
export const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;

export interface AppDeps {
  healthRepository: HealthRepository;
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
  app.get(
    '/health',
    createHealthHandler({
      repository: deps.healthRepository,
      logger: deps.logger,
      clock: deps.clock ?? (() => new Date()),
      timeoutMs: deps.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS,
    }),
  );
  app.notFound(notFoundHandler);
  app.onError(createErrorHandler(deps.logger));
  return app;
}
