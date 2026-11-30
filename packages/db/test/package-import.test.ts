import { expect, test } from 'bun:test';
// Imported through the workspace package name to verify the `exports` map resolves both at
// runtime and for the type checker.
import { createDb, projects, TASK_STATUSES } from '@agent-studio/db';
import type { DbHandle } from '@agent-studio/db';
import { DEFAULT_PROTECTED_PATHS, RUN_STATUSES } from '@agent-studio/db/constants';

test('@agent-studio/db is importable by its package name', () => {
  expect(typeof createDb).toBe('function');
  expect(projects).toBeDefined();
  expect(TASK_STATUSES).toContain('backlog');
  const handle: DbHandle | undefined = undefined;
  expect(handle).toBeUndefined();
});

test('@agent-studio/db/constants is importable without the driver', async () => {
  expect(DEFAULT_PROTECTED_PATHS).toContain('Caddyfile');
  expect(RUN_STATUSES).toContain('integrating');
  // The UI imports this entry point, so it must not pull in drizzle-orm or postgres.
  const source = await Bun.file(new URL('../src/constants.ts', import.meta.url)).text();
  expect(source).not.toMatch(/^\s*(import|export .* from)\b/m);
});
