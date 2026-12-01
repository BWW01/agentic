/**
 * `bun run test:db` (ADR 0006): the full test suite with the DB integration tests enabled.
 * Exits non-zero before running anything when `TEST_DATABASE_URL` is missing or unsafe, so an
 * integration run can never be "silently green" with every DB test skipped.
 */
import { assertSafeTestDatabaseUrl } from '../packages/db/src/testing.ts';

/** The fixed reason why the DB tests cannot run, or null. Never contains a URL. */
export function testDbProblem(env: Readonly<Record<string, string | undefined>>): string | null {
  try {
    assertSafeTestDatabaseUrl(env);
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : 'invalid test database configuration';
  }
}

if (import.meta.main) {
  const problem = testDbProblem(process.env);
  if (problem !== null) {
    process.stderr.write(`test:db: ${problem}\n`);
    process.exit(1);
  }
  const child = Bun.spawn([process.execPath, 'test', ...process.argv.slice(2)], {
    stdio: ['inherit', 'inherit', 'inherit'],
  });
  process.exit(await child.exited);
}
