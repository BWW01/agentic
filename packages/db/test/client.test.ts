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
  ])('rejects %s without echoing the URL', (_name, url) => {
    let error: unknown;
    try {
      createDb(url);
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Error);
    const message = (error as Error).message;
    expect(message).toContain('Invalid database URL');
    if (url !== '') expect(message).not.toContain(url.trim());
    expect(message).not.toContain('pw');
  });

  test.each(['postgres://u@localhost/db', 'postgresql://u@localhost/db'])('accepts %s', (url) => {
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

  test('close() resolves when no connection was ever opened', async () => {
    const { close } = createDb('postgres://u@127.0.0.1:1/never_used_test');
    await expect(close()).resolves.toBeUndefined();
  });
});
