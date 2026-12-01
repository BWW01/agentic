import { createHmac } from 'node:crypto';
import type { Hono } from 'hono';
import { createLogger, SESSION_COOKIE_NAME } from '@agent-studio/shared';
import type { Logger } from '@agent-studio/shared';
import type { AuthDeps } from '../src/app.ts';
import type { SessionRepository, StoredSession } from '../src/auth/repository.ts';
import { hashSessionToken, newSessionToken } from '../src/auth/session.ts';
import type { HeartbeatSnapshot } from '../src/health/evaluate.ts';
import type { HealthRepository } from '../src/health/repository.ts';

/** A logger writing JSON lines into memory (pino writes synchronously to a `write` stream). */
export function memoryLogger(): {
  logger: Logger;
  lines: string[];
  records: () => Record<string, unknown>[];
} {
  const lines: string[] = [];
  const logger = createLogger('api-test', {
    level: 'debug',
    destination: { write: (line: string) => void lines.push(line) },
  });
  return {
    logger,
    lines,
    records: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

/** An in-memory {@link HealthRepository}; `fail` makes every call reject like a dead DB. */
export function fakeHealthRepository(state: {
  dbNow?: Date;
  heartbeat?: HeartbeatSnapshot | null;
  fail?: Error;
  hang?: boolean;
}): HealthRepository {
  const answer = <T>(value: T): Promise<T> => {
    if (state.hang) return new Promise<T>(() => {});
    return state.fail ? Promise.reject(state.fail) : Promise.resolve(value);
  };
  return {
    dbNow: () => answer(state.dbNow ?? new Date('2026-11-30T12:00:00.000Z')),
    heartbeat: () => answer(state.heartbeat ?? null),
  };
}

// Obviously fake values only; the hash is generated at runtime (cheap argon2id parameters).
export const FAKE_PASSWORD = 'fake-admin-pw-t5';
export const FAKE_PASSWORD_HASH = await Bun.password.hash(FAKE_PASSWORD, {
  algorithm: 'argon2id',
  memoryCost: 8,
  timeCost: 1,
});
export const FAKE_SESSION_SECRET = 'fake-session-secret-t5-0123456789abcdef';

/** An in-memory {@link SessionRepository}; `rows` is keyed by the token hash. */
export function fakeSessionRepository(): {
  repository: SessionRepository;
  rows: Map<string, StoredSession>;
} {
  const rows = new Map<string, StoredSession>();
  const repository: SessionRepository = {
    create: async (session) => void rows.set(session.tokenHash, { ...session }),
    findByTokenHash: async (tokenHash) => rows.get(tokenHash) ?? null,
    deleteByTokenHash: async (tokenHash) => void rows.delete(tokenHash),
    deleteExpired: async (now) => {
      for (const [hash, row] of rows) if (row.expiresAt <= now) rows.delete(hash);
    },
  };
  return { repository, rows };
}

/** `Cookie` header value for a signed session cookie (the format of Hono's `setSignedCookie`). */
export function signedSessionCookie(token: string, secret = FAKE_SESSION_SECRET): string {
  const signature = createHmac('sha256', secret).update(token).digest('base64');
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(`${token}.${signature}`)}`;
}

/**
 * Auth dependencies for `createApp` with a fake repository that already holds one session
 * (valid until 2100); `cookie` authenticates as that session.
 */
export function testAuth(overrides: Partial<AuthDeps> = {}): {
  auth: AuthDeps;
  cookie: string;
  rows: Map<string, StoredSession>;
} {
  const { repository, rows } = fakeSessionRepository();
  const token = newSessionToken();
  rows.set(hashSessionToken(token), {
    tokenHash: hashSessionToken(token),
    expiresAt: new Date('2100-01-01T00:00:00.000Z'),
  });
  const auth: AuthDeps = {
    passwordHash: FAKE_PASSWORD_HASH,
    sessionSecret: FAKE_SESSION_SECRET,
    cookieSecure: false,
    sessionRepository: repository,
    ...overrides,
  };
  return { auth, cookie: signedSessionCookie(token), rows };
}

/** `app.request`/`app.fetch` that send the given session cookie (routes are default-deny). */
export function withSession(app: Hono, cookie: string) {
  const fetch = async (req: Request): Promise<Response> => {
    const headers = new Headers(req.headers);
    headers.append('cookie', cookie);
    return app.fetch(new Request(req, { headers }));
  };
  const request = (input: string | Request, init?: RequestInit): Promise<Response> =>
    fetch(
      input instanceof Request ? input : new Request(new URL(input, 'http://localhost').href, init),
    );
  return { fetch, request };
}
