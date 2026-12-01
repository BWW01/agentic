import { createDb } from '@agent-studio/db';
import { apiError, createLogger } from '@agent-studio/shared';
import { createApp } from './app.ts';
import { createDrizzleSessionRepository } from './auth/repository.ts';
import { parseApiEnv } from './env.ts';
import { installFatalHandlers } from './fatal.ts';
import type { ApiEnv } from './env.ts';
import { createDrizzleHealthRepository } from './health/repository.ts';
import { INTERNAL_MESSAGE, loggableError } from './middleware/error.ts';

const log = createLogger('api');
// First, so even a start-up failure (e.g. an unbindable `API_HOST`) goes through pino.
installFatalHandlers(log);

function start(env: ApiEnv): void {
  const { db, close } = createDb(env.DATABASE_URL);
  const app = createApp({
    healthRepository: createDrizzleHealthRepository(db),
    auth: {
      passwordHash: env.ADMIN_PASSWORD_HASH,
      sessionSecret: env.SESSION_SECRET,
      cookieSecure: env.COOKIE_SECURE,
      sessionRepository: createDrizzleSessionRepository(db),
    },
    logger: log,
  });
  const server = Bun.serve({
    hostname: env.API_HOST,
    port: env.API_PORT,
    // Never Bun's development error page (it shows stack traces).
    development: false,
    fetch: app.fetch,
    error(err) {
      log.error({ err: loggableError(err) }, 'unhandled server error');
      return Response.json(apiError('INTERNAL', INTERNAL_MESSAGE), { status: 500 });
    },
  });
  log.info({ port: server.port }, 'api listening');

  let stopping = false;
  const shutdown = async (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, 'api shutting down');
    await server.stop();
    await close();
    process.exit(0);
  };
  process.on('SIGINT', (signal) => void shutdown(signal));
  process.on('SIGTERM', (signal) => void shutdown(signal));
}

const parsed = parseApiEnv(process.env);
if (parsed.success) {
  start(parsed.env);
} else {
  // Only variable names, Zod codes and messages: never values or the env object.
  const names = [...new Set(parsed.issues.map((issue) => issue.variable))].join(', ');
  log.fatal({ issues: parsed.issues }, `invalid environment: ${names}`);
  process.exitCode = 1;
}
