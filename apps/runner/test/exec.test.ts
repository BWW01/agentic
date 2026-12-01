import { describe, expect, test } from 'bun:test';
import { runCommand } from '../src/exec.ts';

// Runs the current Bun binary with inline scripts (never the `claude` CLI).
const BUN = process.execPath;
const ENV = { PATH: process.env.PATH ?? '' };

describe('runCommand (Bun.spawn)', () => {
  test('returns the exit code and stdout; arguments are not interpreted by a shell', async () => {
    const result = await runCommand(
      [BUN, '-e', 'process.stdout.write(JSON.stringify(process.argv.slice(-2)))', '$(id)', 'a b;c'],
      { env: ENV, timeoutMs: 10_000 },
    );
    expect(result).toEqual({ exitCode: 0, stdout: '["$(id)","a b;c"]', timedOut: false });
  });

  test('passes exactly the given env', async () => {
    const result = await runCommand(
      [BUN, '-e', 'process.stdout.write(String(process.env.ANTHROPIC_API_KEY) + process.env.ONLY)'],
      { env: { ...ENV, ONLY: '-set' }, timeoutMs: 10_000 },
    );
    expect(result.stdout).toBe('undefined-set');
  });

  test('reports a non-zero exit code and does not capture stderr', async () => {
    const result = await runCommand(
      [BUN, '-e', 'console.error("synthetic-stderr"); process.stdout.write("{}"); process.exit(1)'],
      { env: ENV, timeoutMs: 10_000 },
    );
    expect(result).toEqual({ exitCode: 1, stdout: '{}', timedOut: false });
  });

  test('kills the process after the timeout', async () => {
    const started = Date.now();
    const result = await runCommand([BUN, '-e', 'setTimeout(() => {}, 60_000)'], {
      env: ENV,
      timeoutMs: 200,
    });
    expect(result).toEqual({ exitCode: null, stdout: '', timedOut: true });
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  test('the timeout also ends a stdout read held open by a detached grandchild', async () => {
    // The child exits at once; its grandchild inherits stdout and keeps it open for 5 s.
    const grandchild = `setTimeout(() => {}, 5000)`;
    const script = `
      const { spawn } = require('node:child_process');
      spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], {
        detached: true,
        stdio: ['ignore', 'inherit', 'ignore'],
      }).unref();
      process.stdout.write('partial');
    `;
    const started = Date.now();
    const result = await runCommand([BUN, '-e', script], { env: ENV, timeoutMs: 500 });
    expect(result).toEqual({ exitCode: null, stdout: '', timedOut: true });
    expect(Date.now() - started).toBeLessThan(3_000);
  }, 10_000);

  test('an abort signal kills the process (exit code null)', async () => {
    const controller = new AbortController();
    const pending = runCommand([BUN, '-e', 'setTimeout(() => {}, 60_000)'], {
      env: ENV,
      timeoutMs: 10_000,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 100);
    expect(await pending).toEqual({ exitCode: null, stdout: '', timedOut: false });
  });

  test('a missing executable rejects with code ENOENT', async () => {
    const pending = runCommand(['agent-studio-no-such-binary', 'auth', 'status'], {
      env: { PATH: '/nonexistent' },
      timeoutMs: 1_000,
    });
    await expect(pending).rejects.toMatchObject({ code: 'ENOENT' });
  });

  test('output above the 1 MiB cap kills the process: no exit code, a truncated stdout', async () => {
    const result = await runCommand([BUN, '-e', 'process.stdout.write("x".repeat(3_000_000))'], {
      env: ENV,
      timeoutMs: 10_000,
    });
    expect(result.exitCode).toBeNull();
    expect(result.timedOut).toBe(false);
    expect(result.stdout.length).toBeLessThan(3_000_000);
  });

  test('an already aborted signal rejects without leaving a process', async () => {
    const controller = new AbortController();
    controller.abort();
    const pending = runCommand([BUN, '-e', 'setTimeout(() => {}, 5000)'], {
      env: ENV,
      timeoutMs: 10_000,
      signal: controller.signal,
    });
    await expect(pending).rejects.toBeDefined();
  });
});
