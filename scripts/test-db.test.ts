import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { testDbProblem } from './test-db.ts';

const SCRIPT = fileURLToPath(new URL('./test-db.ts', import.meta.url));

describe('testDbProblem', () => {
  test('null for a safe *_test URL', () => {
    expect(
      testDbProblem({ TEST_DATABASE_URL: 'postgres://app:fake-pw@127.0.0.1/agent_studio_test' }),
    ).toBeNull();
  });

  test('a fixed message when the URL is missing or unsafe', () => {
    expect(testDbProblem({})).toBe('TEST_DATABASE_URL is not set');
    expect(
      testDbProblem({ TEST_DATABASE_URL: 'postgres://app:fake-pw@127.0.0.1/agent_studio' }),
    ).toContain('ending in "_test"');
  });
});

describe('bun run test:db', () => {
  test('exits non-zero without TEST_DATABASE_URL and runs no tests', async () => {
    // An empty temporary cwd and --no-env-file: no `.env` can provide the variable.
    const cwd = await mkdtemp(join(tmpdir(), 'test-db-'));
    try {
      const child = Bun.spawn([process.execPath, '--no-env-file', SCRIPT], {
        cwd,
        env: { PATH: process.env.PATH ?? '' },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [code, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      expect(code).toBe(1);
      expect(stderr).toBe('test:db: TEST_DATABASE_URL is not set\n');
      expect(stdout).toBe('');
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });
});
