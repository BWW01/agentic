import { eq, lte } from 'drizzle-orm';
import { sessions } from '@agent-studio/db';
import type { Database } from '@agent-studio/db';

/** A stored session: only the SHA-256 hash of the token is ever persisted (ADR 0007). */
export interface StoredSession {
  tokenHash: string;
  expiresAt: Date;
}

export interface SessionRepository {
  create(session: StoredSession): Promise<void>;
  findByTokenHash(tokenHash: string): Promise<StoredSession | null>;
  deleteByTokenHash(tokenHash: string): Promise<void>;
  /** Removes every session that expired at or before `now`. */
  deleteExpired(now: Date): Promise<void>;
}

export function createDrizzleSessionRepository(db: Database): SessionRepository {
  return {
    async create(session) {
      await db.insert(sessions).values(session);
    },
    async findByTokenHash(tokenHash) {
      const rows = await db
        .select({ tokenHash: sessions.tokenHash, expiresAt: sessions.expiresAt })
        .from(sessions)
        .where(eq(sessions.tokenHash, tokenHash))
        .limit(1);
      return rows[0] ?? null;
    },
    async deleteByTokenHash(tokenHash) {
      await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
    },
    async deleteExpired(now) {
      await db.delete(sessions).where(lte(sessions.expiresAt, now));
    },
  };
}
