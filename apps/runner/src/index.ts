import { createDb } from '@agent-studio/db';
import { createLogger } from '@agent-studio/shared';
import packageJson from '../package.json' with { type: 'json' };
import { checkClaudeAuth } from './claude-auth.ts';
import { parseRunnerEnv } from './env.ts';
import type { RunnerEnv } from './env.ts';
import { runCommand } from './exec.ts';
import { startHeartbeatLoop } from './heartbeat.ts';
import { createDrizzleHeartbeatRepository } from './repository.ts';

const log = createLogger('runner');

function start(env: RunnerEnv): void {
  // One connection is enough for a write every 5 s.
  const { db, close } = createDb(env.DATABASE_URL, { max: 1 });
  const loop = startHeartbeatLoop({
    repository: createDrizzleHeartbeatRepository(db),
    checkAuth: (signal) => checkClaudeAuth(runCommand, { env: process.env, signal }),
    logger: log,
    identity: { pid: process.pid, version: packageJson.version, startedAt: new Date() },
  });
  log.info({ pid: process.pid, version: packageJson.version }, 'runner started');

  let stopping = false;
  const shutdown = async (signal: NodeJS.Signals) => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, 'runner shutting down');
    loop.stop();
    try {
      await close();
    } catch (err) {
      log.warn({ err }, 'closing the database pool failed');
    }
    process.exit(0);
  };
  process.on('SIGINT', (signal) => void shutdown(signal));
  process.on('SIGTERM', (signal) => void shutdown(signal));
}

const parsed = parseRunnerEnv(process.env);
if (parsed.success) {
  start(parsed.env);
} else {
  // Only variable names, Zod codes and messages: never values or the env object.
  const names = [...new Set(parsed.issues.map((issue) => issue.variable))].join(', ');
  log.fatal({ issues: parsed.issues }, `invalid environment: ${names}`);
  process.exitCode = 1;
}
