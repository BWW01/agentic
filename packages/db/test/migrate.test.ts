import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { createDb } from '../src/client.ts';
import { describeMigrationError, MIGRATIONS_FOLDER } from '../src/migrate.ts';
import * as schema from '../src/schema/index.ts';

const MIGRATE_SCRIPT = join(import.meta.dir, '..', 'src', 'migrate.ts');

describe('generated migrations', () => {
  test('the folder holds the drizzle-kit journal with the first migration', () => {
    const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });
    expect(migrations.length).toBeGreaterThanOrEqual(1);
    expect(migrations[0]?.sql.join('\n')).toContain('CREATE TABLE "runner_heartbeat"');
  });

  test('the latest snapshot matches the schema (re-running db:generate creates nothing)', async () => {
    const journal = JSON.parse(
      await readFile(join(MIGRATIONS_FOLDER, 'meta', '_journal.json'), 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    const last = journal.entries.at(-1);
    if (!last) throw new Error('empty migration journal');
    const snapshotFile = join(
      MIGRATIONS_FOLDER,
      'meta',
      `${String(last.idx).padStart(4, '0')}_snapshot.json`,
    );
    const snapshot = JSON.parse(await readFile(snapshotFile, 'utf8')) as ReturnType<
      typeof generateDrizzleJson
    >;
    const current = generateDrizzleJson(schema, snapshot.id);
    expect(await generateMigration(snapshot, current)).toEqual([]);
  });

  test('ADR 0010 ON DELETE actions and created_at columns are in the SQL', async () => {
    const sql = (await readFile(join(MIGRATIONS_FOLDER, '0000_init.sql'), 'utf8')).replace(
      /\s+/g,
      ' ',
    );
    expect(sql).toContain(
      'FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade',
    );
    expect(sql).toContain(
      'FOREIGN KEY ("agent_id") REFERENCES "public"."agents"("id") ON DELETE restrict',
    );
    expect(sql).toContain(
      'FOREIGN KEY ("credential_id") REFERENCES "public"."credentials"("id") ON DELETE set null',
    );
    for (const table of ['agent_versions', 'runs', 'jobs']) {
      const body = sql.slice(sql.indexOf(`CREATE TABLE "${table}"`));
      expect(body.slice(0, body.indexOf(');'))).toContain(
        '"created_at" timestamp with time zone DEFAULT now() NOT NULL',
      );
    }
  });
});

describe('db:migrate entry point', () => {
  async function runScript(env: Record<string, string>) {
    // An empty temporary cwd and --no-env-file: no `.env` can leak into the child.
    const cwd = await mkdtemp(join(tmpdir(), 'db-migrate-'));
    try {
      const child = Bun.spawn([process.execPath, '--no-env-file', MIGRATE_SCRIPT], {
        cwd,
        env: { PATH: process.env.PATH ?? '', ...env },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      const [code, stdout, stderr] = await Promise.all([
        child.exited,
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
      ]);
      return { code, output: stdout + stderr };
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  }

  test('exits 1 when DATABASE_URL is missing', async () => {
    const { code, output } = await runScript({});
    expect(code).toBe(1);
    expect(output).toContain('DATABASE_URL is not set');
  });

  test('exits 1 on a malformed URL without printing it', async () => {
    const { code, output } = await runScript({ DATABASE_URL: 'postgres://app:fake-pw-t3@/x' });
    expect(code).toBe(1);
    expect(output).toContain('db:migrate failed');
    expect(output).not.toContain('fake-pw-t3');
  });

  test('exits 1 when the database is unreachable, without printing the password', async () => {
    // Port 1 on loopback: the connection is refused at once.
    const { code, output } = await runScript({
      DATABASE_URL: 'postgres://app:fake-pw-t3@127.0.0.1:1/agent_studio',
    });
    expect(code).toBe(1);
    expect(output).toContain('db:migrate failed: connection refused');
    expect(output).toContain('(ECONNREFUSED)');
    expect(output).not.toContain('fake-pw-t3');
  });

  test('a wrong password shows the SQLSTATE and a fixed description, not the server text', async () => {
    // A fake server that answers the startup message with a FATAL 28P01 ErrorResponse.
    const field = (type: string, value: string) => `${type}${value}\0`;
    const fields =
      field('S', 'FATAL') +
      field('V', 'FATAL') +
      field('C', '28P01') +
      field('M', 'password authentication failed for user "app-t3-user"') +
      '\0';
    const body = Buffer.from(fields, 'utf8');
    const header = Buffer.alloc(5);
    header.write('E', 0);
    header.writeInt32BE(body.length + 4, 1);
    const server = Bun.listen({
      hostname: '127.0.0.1',
      port: 0,
      socket: {
        data(socket) {
          socket.write(Buffer.concat([header, body]));
          socket.end();
        },
      },
    });
    try {
      const { code, output } = await runScript({
        DATABASE_URL: `postgres://app-t3-user:fake-pw-t3@127.0.0.1:${server.port}/agent_studio`,
      });
      expect(code).toBe(1);
      expect(output).toContain('db:migrate failed: authentication failed');
      expect(output).toContain('(28P01)');
      expect(output).not.toContain('fake-pw-t3');
      expect(output).not.toContain('app-t3-user');
      expect(output).not.toContain(String(server.port));
    } finally {
      server.stop(true);
    }
  });
});

describe('describeMigrationError', () => {
  const pgError = (code: string) =>
    Object.assign(new Error('server text with secret-ish-pw'), { code });
  // What Drizzle throws: the SQL (and its parameters) in the message, the Postgres error as cause.
  const drizzleError = (cause: unknown) =>
    new Error('Failed query: select secret-ish-pw\nparams: secret-ish-pw', { cause });

  test.each([
    ['28P01', 'authentication failed'],
    ['3D000', 'the database does not exist'],
    ['ECONNREFUSED', 'connection refused'],
    ['CONNECT_TIMEOUT', 'connection timed out'],
  ])('%s anywhere in the cause chain gets its fixed description', (code, description) => {
    for (const err of [pgError(code), drizzleError(pgError(code))]) {
      const text = describeMigrationError(err);
      expect(text).toStartWith(description);
      expect(text).toEndWith(`(${code})`);
      expect(text).not.toContain('secret-ish-pw');
    }
  });

  test('an unknown but well-formed code is shown with a generic description', () => {
    expect(describeMigrationError(drizzleError(pgError('XX000')))).toBe('database error (XX000)');
  });

  test('a code that is not a SQLSTATE or error-code shape is never echoed', () => {
    const text = describeMigrationError(pgError('secret-ish-pw'));
    expect(text).toBe('unexpected error (no error code)');
  });

  test('no code at all, or a non-Error value: a fixed text', () => {
    expect(describeMigrationError(new Error('secret-ish-pw'))).toBe(
      'unexpected error (no error code)',
    );
    expect(describeMigrationError('secret-ish-pw')).toBe('unexpected error (no error code)');
  });

  test('the invalid-URL rejection keeps its own fixed message', () => {
    let thrown: unknown;
    try {
      createDb('postgres://app:secret-ish-pw@/x');
    } catch (err) {
      thrown = err;
    }
    expect(describeMigrationError(thrown)).toStartWith('Invalid database URL');
    expect(describeMigrationError(thrown)).not.toContain('secret-ish-pw');
  });
});
