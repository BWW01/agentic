import { describe, expect, test } from 'bun:test';
import * as schema from '../src/schema/index.ts';
import {
  assertSafeTestDatabaseUrl,
  createTestDb,
  hasTestDb,
  SCHEMA_TABLE_NAMES,
} from '../src/testing.ts';

// Obviously fake URLs and passwords only; no database is contacted in this file.
const TEST_URL = 'postgres://app:fake-pw@127.0.0.1:5432/agent_studio_test';
const DEV_URL = 'postgres://app:fake-pw@127.0.0.1:5432/agent_studio';

describe('hasTestDb', () => {
  test('true only when TEST_DATABASE_URL is a non-empty string', () => {
    expect(hasTestDb({ TEST_DATABASE_URL: TEST_URL })).toBe(true);
    expect(hasTestDb({ TEST_DATABASE_URL: '' })).toBe(false);
    expect(hasTestDb({})).toBe(false);
  });
});

describe('assertSafeTestDatabaseUrl', () => {
  test('accepts a *_test database that differs from DATABASE_URL', () => {
    expect(assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: TEST_URL, DATABASE_URL: DEV_URL })).toBe(
      TEST_URL,
    );
    expect(assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: TEST_URL })).toBe(TEST_URL);
  });

  test('refuses a missing TEST_DATABASE_URL', () => {
    expect(() => assertSafeTestDatabaseUrl({ DATABASE_URL: DEV_URL })).toThrow(
      'TEST_DATABASE_URL is not set',
    );
    expect(() => assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: '' })).toThrow(
      'TEST_DATABASE_URL is not set',
    );
  });

  test.each([
    'postgres://app:fake-pw@127.0.0.1:5432/agent_studio',
    'postgres://app:fake-pw@127.0.0.1:5432/agent_studio_test_old',
    'postgres://app:fake-pw@127.0.0.1:5432/test',
    'postgres://app:fake-pw@127.0.0.1:5432/agent_studio_TEST',
    'postgres://app:fake-pw@127.0.0.1:5432/',
    'postgres://app:fake-pw@127.0.0.1:5432',
  ])('refuses a database name not ending in _test: %s', (url) => {
    expect(() => assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: url })).toThrow(
      'must name a database ending in "_test"',
    );
  });

  test('refuses a malformed TEST_DATABASE_URL without echoing it', () => {
    for (const url of ['mysql://h/x_test', 'not a url_test', 'postgres://u:fake-pw@/x_test']) {
      let message = '';
      try {
        assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: url });
      } catch (err) {
        message = (err as Error).message;
      }
      expect(message).toBe('TEST_DATABASE_URL is not a valid postgres:// URL');
    }
  });

  test('refuses TEST_DATABASE_URL equal to DATABASE_URL', () => {
    expect(() =>
      assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: TEST_URL, DATABASE_URL: TEST_URL }),
    ).toThrow('TEST_DATABASE_URL must differ from DATABASE_URL');
  });

  test.each([
    // Different credentials or query, same database.
    'postgres://other:other-fake-pw@127.0.0.1:5432/agent_studio_test',
    'postgres://app:fake-pw@127.0.0.1:5432/agent_studio_test?sslmode=disable',
    // Default port and host case.
    'postgresql://app:fake-pw@127.0.0.1/agent_studio_test',
    // Percent-encoded database name.
    'postgres://app:fake-pw@127.0.0.1:5432/agent%5Fstudio_test',
  ])('refuses a DATABASE_URL pointing to the same database: %s', (devUrl) => {
    expect(() =>
      assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: TEST_URL, DATABASE_URL: devUrl }),
    ).toThrow('TEST_DATABASE_URL must differ from DATABASE_URL');
  });

  test('host names are compared case-insensitively', () => {
    expect(() =>
      assertSafeTestDatabaseUrl({
        TEST_DATABASE_URL: 'postgres://app@DB.local/agent_studio_test',
        DATABASE_URL: 'postgres://app@db.local:5432/agent_studio_test',
      }),
    ).toThrow('TEST_DATABASE_URL must differ from DATABASE_URL');
  });

  test('a dev database on another host or port, or a malformed DATABASE_URL, is allowed', () => {
    for (const devUrl of [
      'postgres://app:fake-pw@10.0.0.2:5432/agent_studio',
      'postgres://app:fake-pw@127.0.0.1:5433/agent_studio',
      'not a url',
    ]) {
      expect(assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: TEST_URL, DATABASE_URL: devUrl })).toBe(
        TEST_URL,
      );
    }
  });

  test.each([
    'postgres://app:fake-pw@10.0.0.2:5432/agent_studio_test',
    'postgres://app:fake-pw@127.0.0.1:5433/agent_studio_test',
    // Another host string for the same server: the host comparison cannot catch this one.
    'postgres://app:fake-pw@localhost:5432/agent_studio_test',
    'postgres://app:fake-pw@localhost/other_test',
  ])('refuses a DATABASE_URL whose database also ends in _test: %s', (devUrl) => {
    expect(() =>
      assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: TEST_URL, DATABASE_URL: devUrl }),
    ).toThrow('DATABASE_URL must not name a database ending in "_test"');
  });

  test.each([
    `${TEST_URL}?database=agent_studio`,
    `${TEST_URL}?db=agent_studio`,
    `${TEST_URL}?user=postgres`,
    `${TEST_URL}?options=-c%20search_path%3Dother`,
    `${TEST_URL}?sslmode=disable&DATABASE=agent_studio`,
    `${TEST_URL}?Options=x`,
  ])('refuses a query parameter that could replace the database or role: %s', (url) => {
    expect(() =>
      assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: url, DATABASE_URL: DEV_URL }),
    ).toThrow('TEST_DATABASE_URL must not set the query parameters database, db, user, options');
  });

  test('harmless query parameters are allowed', () => {
    const url = `${TEST_URL}?sslmode=disable&application_name=tests`;
    expect(assertSafeTestDatabaseUrl({ TEST_DATABASE_URL: url, DATABASE_URL: DEV_URL })).toBe(url);
  });

  test('error messages never contain the URLs or passwords', () => {
    const cases = [
      { TEST_DATABASE_URL: 'postgres://app:secret-ish-pw@127.0.0.1/prod' },
      { TEST_DATABASE_URL: 'postgres://app:secret-ish-pw@/x_test' },
      {
        TEST_DATABASE_URL: 'postgres://app:secret-ish-pw@127.0.0.1/x_test',
        DATABASE_URL: 'postgres://app:secret-ish-pw@127.0.0.1/x_test',
      },
      { TEST_DATABASE_URL: 'postgres://app:secret-ish-pw@127.0.0.1/x_test?database=secret-ish-pw' },
      {
        TEST_DATABASE_URL: 'postgres://app:secret-ish-pw@127.0.0.1/x_test',
        DATABASE_URL: 'postgres://app:secret-ish-pw@127.0.0.1/y_test',
      },
    ];
    for (const env of cases) {
      try {
        assertSafeTestDatabaseUrl(env);
        throw new Error('expected a rejection');
      } catch (err) {
        expect((err as Error).message).not.toContain('secret-ish-pw');
        expect((err as Error).message).not.toContain('127.0.0.1');
      }
    }
  });
});

describe('SCHEMA_TABLE_NAMES', () => {
  test('lists all 14 schema tables, sorted', () => {
    expect(SCHEMA_TABLE_NAMES).toHaveLength(14);
    expect([...SCHEMA_TABLE_NAMES]).toEqual([...SCHEMA_TABLE_NAMES].sort());
    expect(SCHEMA_TABLE_NAMES).toContain('runner_heartbeat');
    expect(SCHEMA_TABLE_NAMES).toContain('sessions');
    expect(SCHEMA_TABLE_NAMES).not.toContain('__drizzle_migrations');
    expect(Object.keys(schema).length).toBeGreaterThan(SCHEMA_TABLE_NAMES.length);
  });
});

describe('createTestDb guards run before any connection', () => {
  test('rejects an unsafe URL without opening a socket', async () => {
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
      const prod = `postgres://app:fake-pw@127.0.0.1:${server.port}/agent_studio`;
      const test = `postgres://app:fake-pw@127.0.0.1:${server.port}/agent_studio_test`;
      await expect(createTestDb({ TEST_DATABASE_URL: prod })).rejects.toThrow('ending in "_test"');
      await expect(createTestDb({ TEST_DATABASE_URL: test, DATABASE_URL: test })).rejects.toThrow(
        'must differ from DATABASE_URL',
      );
      await expect(createTestDb({})).rejects.toThrow('TEST_DATABASE_URL is not set');
      await Bun.sleep(50);
      expect(connections).toBe(0);
    } finally {
      server.stop(true);
    }
  });
});
