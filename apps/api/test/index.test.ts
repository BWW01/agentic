import { describe, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { healthResponseSchema } from '@agent-studio/shared';
import { FAKE_PASSWORD_HASH, FAKE_SESSION_SECRET } from './helpers.ts';

// Starts the real entry point as a child process. `--no-env-file` and an explicit env make it
// independent of any `.env`; the DB URL points at a refused loopback port (no database needed).
const ENTRY = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const SYNTHETIC_PW = 'synthetic-pw-000';

function spawnApi(env: Record<string, string>) {
  return Bun.spawn([process.execPath, '--no-env-file', ENTRY], {
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      LOG_LEVEL: 'info',
      ADMIN_PASSWORD_HASH: FAKE_PASSWORD_HASH,
      SESSION_SECRET: FAKE_SESSION_SECRET,
      ...env,
    },
    stdout: 'pipe',
    stderr: 'pipe',
  });
}

async function freePort(): Promise<number> {
  const listener = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } });
  const { port } = listener;
  listener.stop(true);
  return port;
}

async function waitForHealth(port: number): Promise<Response> {
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      return await fetch(`http://127.0.0.1:${port}/health`);
    } catch (err) {
      if (Date.now() > deadline) throw err;
      await Bun.sleep(50);
    }
  }
}

describe('api entry point', () => {
  test('invalid env: exits with 1 and names the variables without their values', async () => {
    const child = spawnApi({
      DATABASE_URL: `mysql://root:${SYNTHETIC_PW}@db/app`,
      API_PORT: `x${SYNTHETIC_PW}`,
    });
    expect(await child.exited).toBe(1);
    const output =
      (await new Response(child.stdout).text()) + (await new Response(child.stderr).text());
    expect(output).toContain('invalid environment: DATABASE_URL, API_PORT');
    expect(output).not.toContain(SYNTHETIC_PW);
    expect(output).not.toContain('mysql');
    const line = JSON.parse(output.trim().split('\n')[0] ?? '{}') as Record<string, unknown>;
    expect(line).toMatchObject({ level: 'fatal', name: 'api' });
  }, 15_000);

  test('an unbindable API_HOST: exit 1, a redacted fatal log line, nothing raw on stderr', async () => {
    const child = spawnApi({
      DATABASE_URL: `postgres://app:${SYNTHETIC_PW}@127.0.0.1:1/agent_studio`,
      API_HOST: '999.1.1.1',
      API_PORT: String(await freePort()),
    });
    expect(await child.exited).toBe(1);
    const stdout = await new Response(child.stdout).text();
    expect(await new Response(child.stderr).text()).toBe('');
    expect(stdout).not.toContain(SYNTHETIC_PW);
    const line = JSON.parse(stdout.trim().split('\n')[0] ?? '{}') as Record<string, unknown>;
    expect(line).toMatchObject({
      level: 'fatal',
      name: 'api',
      msg: 'fatal error',
      event: 'uncaughtException',
    });
  }, 15_000);

  test('starts on API_PORT, answers /health, and stops on SIGTERM with exit code 0', async () => {
    const port = await freePort();
    const child = spawnApi({
      DATABASE_URL: `postgres://app:${SYNTHETIC_PW}@127.0.0.1:1/agent_studio`,
      API_PORT: String(port),
    });
    try {
      const res = await waitForHealth(port);
      expect(res.status).toBe(503);
      expect(healthResponseSchema.parse(await res.json()).status).toBe('down');
      // Default deny: an unknown route without a session is 401, not 404.
      const denied = await fetch(`http://127.0.0.1:${port}/nope`);
      expect(denied.status).toBe(401);
      expect(await denied.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
    } finally {
      child.kill('SIGTERM');
    }
    expect(await child.exited).toBe(0);
    const output = await new Response(child.stdout).text();
    expect(output).toContain('"msg":"api listening"');
    expect(output).toContain('"msg":"api shutting down"');
    expect(output).not.toContain(SYNTHETIC_PW);
  }, 20_000);
});
