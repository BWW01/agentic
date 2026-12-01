import { afterEach, describe, expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { createDb } from '../src/client.ts';

// A plain TCP listener stands in for Postgres: it only counts incoming connections and closes
// them immediately. No real database is needed.
function fakeServer() {
  let connections = 0;
  const server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      open(socket) {
        connections += 1;
        socket.end();
      },
      data() {},
    },
  });
  return {
    url: `postgres://app@127.0.0.1:${server.port}/agent_studio_test`,
    connections: () => connections,
    stop: () => server.stop(true),
  };
}

let stopServer: (() => void) | undefined;
afterEach(() => {
  stopServer?.();
  stopServer = undefined;
});

describe('createDb', () => {
  test.each([
    ['empty string', ''],
    ['mysql URL', 'mysql://user:pw@localhost/db'],
    ['bare host', 'localhost:5432/db'],
    ['scheme not at the start', ' postgres://user:pw@localhost/db'],
    // Regressions from the T2 tester handoff: these used to pass our check and then either fell
    // back to the PG* env vars (empty host) or failed inside postgres.js with its own message.
    ['scheme only (no host)', 'postgres://'],
    ['empty host after credentials', 'postgres://user:pw@/db'],
    ['empty host with port', 'postgresql://user:pw@:5432/db'],
    ['non-numeric port', 'postgres://user:pw@localhost:notaport/db'],
    ['port out of range', 'postgres://user:pw@localhost:99999/db'],
    ['unterminated IPv6 host', 'postgres://user:pw@[::1/db'],
    ['bad percent-encoding in password', 'postgres://user:p%ZZw@localhost/db'],
    ['bad percent-encoding in user', 'postgres://us%E0er:pw@localhost/db'],
    ['bad percent-encoding in database', 'postgres://user:pw@localhost/d%ZZb'],
    ['trailing newline', 'postgres://user:pw@localhost/db\n'],
    ['trailing space', 'postgres://user:pw@localhost/db '],
    ['tab inside', 'postgres://user:pw@local\thost/db'],
    ['NUL inside', 'postgres://user:pw@localhost/d\u0000b'],
  ])('rejects %s without echoing the URL', (_name, url) => {
    let error: unknown;
    try {
      createDb(url);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Error);
    // A fixed message for every rejection: nothing from the input can be echoed.
    expect((error as Error).message).toBe(
      'Invalid database URL: expected postgres://[user[:password]@]host[:port]/database',
    );
  });

  test('rejects non-string input with the same message', () => {
    for (const value of [undefined, null, 42, {}]) {
      expect(() => createDb(value as unknown as string)).toThrow('Invalid database URL');
    }
  });

  test('does not attach the parser error as cause (it may quote the URL)', () => {
    let error: unknown;
    try {
      createDb('postgres://user:S3cr3t@localhost:notaport/db');
    } catch (e) {
      error = e;
    }
    expect((error as Error).cause).toBeUndefined();
    expect(String((error as Error).stack)).not.toContain('S3cr3t');
  });

  test.each([
    'postgres://u@localhost/db',
    'postgresql://u@localhost/db',
    'postgres://u:p%40ss@db.example:5432/agent_studio?sslmode=require',
    'postgres://u@[::1]:5432/db',
    'postgres://localhost',
  ])('accepts %s', (url) => {
    const handle = createDb(url);
    expect(typeof handle.close).toBe('function');
    return handle.close(0);
  });

  test('does not open a connection until the first query', async () => {
    const server = fakeServer();
    stopServer = server.stop;
    const { db, close } = createDb(server.url);
    expect(db).toBeDefined();
    await Bun.sleep(50);
    expect(server.connections()).toBe(0);
    await close(0);
    expect(server.connections()).toBe(0);
  });

  test('a query does connect (sanity check of the fake server)', async () => {
    const server = fakeServer();
    stopServer = server.stop;
    const { db, close } = createDb(server.url, { max: 1 });
    // Drizzle queries are thenables, not Promises; wrap so `rejects` can await them.
    await expect(Promise.resolve(db.execute(sql`select 1`))).rejects.toThrow();
    expect(server.connections()).toBeGreaterThanOrEqual(1);
    await close(0);
  });

  test('connectTimeoutSeconds bounds a server that accepts but never answers', async () => {
    const silent = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data() {} } });
    stopServer = () => silent.stop(true);
    const { db, close } = createDb(`postgres://app@127.0.0.1:${silent.port}/silent_test`, {
      max: 1,
      connectTimeoutSeconds: 1,
    });
    const started = Date.now();
    await expect(Promise.resolve(db.execute(sql`select 1`))).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(5000);
    await close(0);
  }, 10_000);

  test('close() resolves when no connection was ever opened', async () => {
    const { close } = createDb('postgres://u@127.0.0.1:1/never_used_test');
    await expect(close()).resolves.toBeUndefined();
  });
});
