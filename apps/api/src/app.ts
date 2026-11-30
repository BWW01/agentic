import { Hono } from 'hono';
import type { Logger } from '@agent-studio/shared';
import type { HealthRepository } from './health/repository.ts';
import { createErrorHandler, normalizeThrown, notFoundHandler } from './middleware/error.ts';
import { createHealthHandler } from './routes/health.ts';

export const DEFAULT_HEALTH_TIMEOUT_MS = 3000;

export interface AppDeps {
  healthRepository: HealthRepository;
  logger: Logger;
  /** Defaults to the system clock. */
  clock?: () => Date;
  /** Defaults to {@link DEFAULT_HEALTH_TIMEOUT_MS}. */
  healthTimeoutMs?: number;
}

/** Builds the api with injected dependencies; `index.ts` only wires and starts it. */
export function createApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.use(normalizeThrown);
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
