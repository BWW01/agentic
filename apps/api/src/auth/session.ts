import { createHash, randomBytes } from 'node:crypto';
import type { SessionRepository } from './repository.ts';

export const SESSION_TOKEN_BYTES = 32;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** 32 random bytes as base64url: exactly 43 characters. */
const TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

export function newSessionToken(): string {
  return randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
}

/** The value stored in `sessions.token_hash`: SHA-256 of the token, hex. */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface SessionService {
  /** Creates a session and returns its raw token (only ever sent in the signed cookie). */
  create(): Promise<{ token: string; expiresAt: Date }>;
  /** True if the token belongs to a stored, unexpired session. */
  isValid(token: string): Promise<boolean>;
  revoke(token: string): Promise<void>;
}

export function createSessionService(deps: {
  repository: SessionRepository;
  clock: () => Date;
  ttlMs?: number;
}): SessionService {
  const ttlMs = deps.ttlMs ?? SESSION_TTL_MS;
  return {
    async create() {
      const now = deps.clock();
      // Expired rows are cleaned up lazily, on login (ADR 0007).
      await deps.repository.deleteExpired(now);
      const token = newSessionToken();
      const expiresAt = new Date(now.getTime() + ttlMs);
      await deps.repository.create({ tokenHash: hashSessionToken(token), expiresAt });
      return { token, expiresAt };
    },
    async isValid(token) {
      if (!TOKEN_FORMAT.test(token)) return false;
      const session = await deps.repository.findByTokenHash(hashSessionToken(token));
      return session !== null && session.expiresAt.getTime() > deps.clock().getTime();
    },
    async revoke(token) {
      if (!TOKEN_FORMAT.test(token)) return;
      await deps.repository.deleteByTokenHash(hashSessionToken(token));
    },
  };
}
