import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { createDb } from '../src/client.ts';
import { SLUG_PATTERN } from '../src/constants.ts';
import * as schema from '../src/schema/index.ts';
import config from '../drizzle.config.ts';

const pkgRoot = join(import.meta.dir, '..');

describe('M0-T2 acceptance: drizzle config and migrations folder', () => {
  test('drizzle.config points to ./migrations and the schema index', () => {
    expect(config.out).toBe('./migrations');
    expect(config.schema).toBe('./src/schema/index.ts');
    expect(config.dialect).toBe('postgresql');
  });

  test('config credentials come only from DATABASE_URL (nothing hard-coded)', () => {
    // T3: `dbCredentials` is set from the env when present, otherwise absent.
    const url = process.env.DATABASE_URL;
    if (url) {
      // Compared as a boolean so that a failure never prints the URL (it may hold a password).
      const credentials = 'dbCredentials' in config ? config.dbCredentials : undefined;
      expect(credentials !== undefined && 'url' in credentials && credentials.url === url).toBe(
        true,
      );
    } else {
      expect('dbCredentials' in config).toBe(false);
    }
  });

  test('migrations folder is created by T3 (drizzle-kit generate)', () => {
    expect(existsSync(join(pkgRoot, 'migrations', 'meta', '_journal.json'))).toBe(true);
  });
});

describe('M0-T2 acceptance: no connection at import time', () => {
  test('importing the package entry in a fresh process opens no socket', async () => {
    let connections = 0;
    const server = Bun.listen({
      hostname: '127.0.0.1',
      port: 0,
      socket: {
        open(s) {
          connections += 1;
          s.end();
        },
        data() {},
      },
    });
    try {
      const proc = Bun.spawn(
        ['bun', '-e', `await import(${JSON.stringify(join(pkgRoot, 'src/index.ts'))})`],
        {
          // PG* env would be used by a driver that connected eagerly.
          env: {
            PATH: process.env.PATH ?? '',
            PGHOST: '127.0.0.1',
            PGPORT: String(server.port),
          },
          stdout: 'ignore',
          stderr: 'pipe',
        },
      );
      expect(await proc.exited).toBe(0);
      await Bun.sleep(50);
      expect(connections).toBe(0);
    } finally {
      server.stop(true);
    }
  });
});

describe('createDb malformed URLs', () => {
  const secret = 'S3cr3tPassw0rd';
  test.each([
    ['non-numeric port', `postgres://u:${secret}@host:notaport/db`],
    ['unterminated IPv6 host', `postgres://u:${secret}@[bad/db`],
    ['empty host after credentials', `postgres://u:${secret}@/db`],
    ['bad percent-encoding', `postgres://u:p%ZZ${secret}@h/db`],
    ['uppercase scheme', `POSTGRES://u:${secret}@h/db`],
    ['leading whitespace', ` postgres://u:${secret}@h/db`],
    ['scheme only (no host)', 'postgres://'],
    ['trailing newline', `postgres://u:${secret}@h/db\n`],
  ])('%s: throws our message and never echoes the password or URL', (_n, url) => {
    let error: unknown;
    try {
      createDb(url);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Error);
    // Fixed after the tester handoff: previously malformed URLs got postgres.js's own error.
    expect((error as Error).message).toContain('Invalid database URL');
    const text = `${(error as Error).message}\n${(error as Error).stack ?? ''}`;
    expect(text).not.toContain(secret);
    expect(text).not.toContain('@h');
  });

  test('null / undefined / non-string input is rejected', () => {
    expect(() => createDb(undefined as unknown as string)).toThrow('Invalid database URL');
    expect(() => createDb(null as unknown as string)).toThrow('Invalid database URL');
    expect(() => createDb(42 as unknown as string)).toThrow('Invalid database URL');
  });

  test('close() is idempotent', async () => {
    const { close } = createDb('postgres://u@127.0.0.1:1/never_used_test');
    await close(0);
    await expect(close(0)).resolves.toBeUndefined();
  });
});

describe('slug check (JS pattern and DB constraint)', () => {
  test.each([
    'DEV',
    'dév',
    'ő',
    'dev\tx',
    'dev\r\n',
    '\ndev',
    '--',
    '-',
    'a-',
    'a_b',
    'a b',
    '日本語',
    'dev\u0000',
    '.hidden',
    '..',
    'a/b',
    'a\\b',
  ])('rejects %p', (s) => {
    expect(SLUG_PATTERN.test(s)).toBe(false);
  });

  test('accepts a very long valid slug (no length limit is enforced; see handoff)', () => {
    expect(SLUG_PATTERN.test(`${'a'.repeat(5000)}-b`)).toBe(true);
  });

  test('pattern is not vulnerable to catastrophic backtracking', () => {
    const start = performance.now();
    SLUG_PATTERN.test(`${'a-'.repeat(20000)}!`);
    expect(performance.now() - start).toBeLessThan(500);
  });

  test('DDL carries the same pattern as a check on both agents and projects', async () => {
    const empty = generateDrizzleJson({});
    const current = generateDrizzleJson(schema, empty.id);
    const ddl = (await generateMigration(empty, current)).join('\n');
    expect(ddl).toContain(
      'CONSTRAINT "agents_slug_kebab_case" CHECK ("agents"."slug" ~ \'^[a-z0-9]+(-[a-z0-9]+)*$\')',
    );
    expect(ddl).toContain(
      'CONSTRAINT "projects_slug_kebab_case" CHECK ("projects"."slug" ~ \'^[a-z0-9]+(-[a-z0-9]+)*$\')',
    );
    expect(ddl).toContain('CONSTRAINT "agents_slug_unique" UNIQUE("slug")');
    expect(ddl).toContain('CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")');
    expect(ddl).toContain('CONSTRAINT "projects_slug_unique" UNIQUE("slug")');
  });

  test('DDL has the required indexes', async () => {
    const empty = generateDrizzleJson({});
    const current = generateDrizzleJson(schema, empty.id);
    const ddl = (await generateMigration(empty, current)).join('\n');
    expect(ddl).toMatch(
      /CREATE INDEX "run_events_run_id_id_idx" ON "run_events" USING btree \("run_id","id"\)/,
    );
    expect(ddl).toMatch(/CREATE INDEX "jobs_status_idx" ON "jobs" USING btree \("status"\)/);
  });
});
