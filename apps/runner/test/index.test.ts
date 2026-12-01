import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Starts the real entry point as a child process. `--no-env-file` and an explicit env make it
// independent of any `.env`; the DB URL points at a refused loopback port (no database needed).
// PATH is an empty directory, so the real `claude` CLI can never be started by these tests.
const ENTRY = fileURLToPath(new URL('../src/index.ts', import.meta.url));
const SYNTHETIC_PW = 'synthetic-pw-000';
const SYNTHETIC_KEY = 'synthetic-api-key-000';
const EMPTY_DIR = mkdtempSync(join(tmpdir(), 'runner-test-'));

afterAll(() => rmSync(EMPTY_DIR, { recursive: true, force: true }));

function spawnRunner(
  env: Record<string, string>,
  argv: string[] = [process.execPath, '--no-env-file', ENTRY],
  cwd = EMPTY_DIR,
) {
  const child = Bun.spawn(argv, {
    cwd,
    env: { PATH: EMPTY_DIR, HOME: EMPTY_DIR, LOG_LEVEL: 'info', ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  let output = '';
  const reading = (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of child.stdout) output += decoder.decode(chunk, { stream: true });
  })();
  return {
    child,
    output: () => output,
    finished: async () => {
      await reading;
      return output + (await new Response(child.stderr).text());
    },
  };
}

async function waitFor(read: () => string, needles: string[]): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!needles.every((needle) => read().includes(needle))) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${needles.join(', ')}`);
    await Bun.sleep(50);
  }
}

describe('runner entry point', () => {
  test('invalid env: exits with 1 and names the variable without its value', async () => {
    const runner = spawnRunner({ DATABASE_URL: `mysql://root:${SYNTHETIC_PW}@db/app` });
    expect(await runner.child.exited).toBe(1);
    const output = await runner.finished();
    expect(output).toContain('invalid environment: DATABASE_URL');
    expect(output).not.toContain(SYNTHETIC_PW);
    expect(output).not.toContain('mysql');
  }, 15_000);

  test('missing DATABASE_URL: exits with 1', async () => {
    const runner = spawnRunner({});
    expect(await runner.child.exited).toBe(1);
    expect(await runner.finished()).toContain('invalid environment: DATABASE_URL');
  }, 15_000);

  test('keeps running on DB errors, reports a missing CLI, and exits 0 on SIGTERM', async () => {
    const runner = spawnRunner({
      DATABASE_URL: `postgres://app:${SYNTHETIC_PW}@127.0.0.1:1/agent_studio`,
      ANTHROPIC_API_KEY: SYNTHETIC_KEY,
    });
    try {
      await waitFor(runner.output, [
        '"msg":"runner started"',
        '"msg":"heartbeat write failed, retrying on the next tick"',
        '"status":"error"',
        '"reason":"claude CLI not found"',
      ]);
      expect(runner.child.exitCode).toBeNull();
    } finally {
      runner.child.kill('SIGTERM');
    }
    expect(await runner.child.exited).toBe(0);
    const output = await runner.finished();
    expect(output).toContain('"msg":"runner shutting down"');
    expect(output).toContain('"signal":"SIGTERM"');
    expect(output).not.toContain(SYNTHETIC_PW);
    expect(output).not.toContain(SYNTHETIC_KEY);
  }, 20_000);

  test('exits 0 on SIGINT', async () => {
    const runner = spawnRunner({
      DATABASE_URL: `postgres://app:${SYNTHETIC_PW}@127.0.0.1:1/agent_studio`,
    });
    await waitFor(runner.output, ['"msg":"runner started"']);
    runner.child.kill('SIGINT');
    expect(await runner.child.exited).toBe(0);
    expect(await runner.finished()).toContain('"signal":"SIGINT"');
  }, 20_000);

  // M0-T6 security finding 4: `bun --filter` did not forward SIGTERM, leaving an orphan runner.
  test('`bun run runner` (root script) passes SIGTERM to the runner', async () => {
    // PATH holds only `bun` (the script calls it by name), never the real `claude` CLI.
    const binDir = join(EMPTY_DIR, 'bin');
    mkdirSync(binDir, { recursive: true });
    symlinkSync(process.execPath, join(binDir, 'bun'));
    const root = fileURLToPath(new URL('../../..', import.meta.url));
    const runner = spawnRunner(
      { PATH: binDir, DATABASE_URL: `postgres://app:${SYNTHETIC_PW}@127.0.0.1:1/agent_studio` },
      [process.execPath, 'run', 'runner'],
      root,
    );
    try {
      await waitFor(runner.output, ['"msg":"runner started"']);
    } finally {
      runner.child.kill('SIGTERM');
    }
    expect(await runner.child.exited).toBe(0);
    expect(await runner.finished()).toContain('"msg":"runner shutting down"');
  }, 20_000);
});
