import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { ESLint } from 'eslint';

// The project-specific lint rules really fire (eslint.config.js). The snippets are linted as if
// they were existing files, so the type-aware rules get a program from the right tsconfig.
const root = join(import.meta.dir, '..');
const eslint = new ESLint({ cwd: root });

async function ruleIds(code: string, file: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath: join(root, file) });
  return result?.messages.map((message) => message.ruleId) ?? [];
}

describe('eslint.config.js project rules', () => {
  test('a floating promise is an error in api, runner, db, shared, web utils and scripts', async () => {
    const code = 'async function work(): Promise<void> {}\nwork();\nexport {};\n';
    for (const file of [
      'apps/api/src/app.ts',
      'apps/runner/src/index.ts',
      'packages/db/src/client.ts',
      'packages/shared/src/errors.ts',
      'apps/web/utils/poller.ts',
      'scripts/test-db.ts',
    ]) {
      expect(await ruleIds(code, file)).toContain('@typescript-eslint/no-floating-promises');
    }
    const handled = 'async function work(): Promise<void> {}\nvoid work();\nexport {};\n';
    expect(await ruleIds(handled, 'apps/api/src/app.ts')).toEqual([]);
  }, 60_000);

  test('a route may not read the request body itself', async () => {
    for (const read of ['c.req.json()', 'c.req.text()', 'c.req.parseBody()', 'c.req.raw.body']) {
      const code = `import type { Context } from 'hono';\nexport const f = async (c: Context) => ${read};\n`;
      expect(await ruleIds(code, 'apps/api/src/routes/health.ts')).toContain(
        'no-restricted-syntax',
      );
    }
    const allowed = `import type { Context } from 'hono';\nexport const f = (c: Context) => c.req.header('host');\n`;
    expect(await ruleIds(allowed, 'apps/api/src/routes/health.ts')).toEqual([]);
  }, 60_000);
});
