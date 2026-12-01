import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createDb, sessions } from '@agent-studio/db';
import type { DbHandle } from '@agent-studio/db';
import { createDrizzleSessionRepository } from '../src/auth/repository.ts';
import { createSessionService, hashSessionToken } from '../src/auth/session.ts';

describe('createDrizzleSessionRepository without a database', () => {
  test('every method rejects when the DB is unreachable', async () => {
    const handle = createDb('postgres://app@127.0.0.1:1/agent_studio_test', { max: 1 });
    const repository = createDrizzleSessionRepository(handle.db);
    const row = { tokenHash: 'x', expiresAt: new Date() };
    await expect(repository.create(row)).rejects.toThrow();
    await expect(repository.findByTokenHash('x')).rejects.toThrow();
    await expect(repository.deleteByTokenHash('x')).rejects.toThrow();
    await expect(repository.deleteExpired(new Date())).rejects.toThrow();
    await handle.close(0);
  });
});

// ADR 0006: runs only against a dedicated, already migrated test database (`bun run test:db`).
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!TEST_DATABASE_URL) {
  console.info('[skip] Drizzle SessionRepository integration test: TEST_DATABASE_URL is not set');
}

describe.skipIf(!TEST_DATABASE_URL)('createDrizzleSessionRepository (integration)', () => {
  let handle: DbHandle;

  beforeAll(async () => {
    const url = String(TEST_DATABASE_URL);
    if (!new URL(url).pathname.endsWith('_test') || url === process.env.DATABASE_URL) {
      throw new Error('TEST_DATABASE_URL must point to a separate *_test database');
    }
    handle = createDb(url, { max: 2 });
    await handle.db.delete(sessions);
  });

  afterAll(async () => {
    await handle.db.delete(sessions);
    await handle.close();
  });

  test('create, find, expire and revoke through the session service', async () => {
    const repository = createDrizzleSessionRepository(handle.db);
    const now = { value: new Date('2026-12-01T10:00:00.000Z') };
    const service = createSessionService({ repository, clock: () => now.value });

    const { token, expiresAt } = await service.create();
    const stored = await repository.findByTokenHash(hashSessionToken(token));
    expect(stored).toEqual({ tokenHash: hashSessionToken(token), expiresAt });
    expect(await repository.findByTokenHash(token)).toBeNull();
    expect(await service.isValid(token)).toBe(true);

    await service.revoke(token);
    expect(await service.isValid(token)).toBe(false);

    const old = await service.create();
    now.value = new Date(old.expiresAt.getTime());
    expect(await service.isValid(old.token)).toBe(false);
    await repository.deleteExpired(now.value);
    expect(await repository.findByTokenHash(hashSessionToken(old.token))).toBeNull();
  });
});
