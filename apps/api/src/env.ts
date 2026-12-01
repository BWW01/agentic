import { z } from 'zod';
import { assertDatabaseUrl } from '@agent-studio/db';
import { DEFAULT_ALLOWED_HOSTS, normalizeHostEntry } from './middleware/host.ts';

export const DEFAULT_API_PORT = 3001;

const PORT_MESSAGE = 'expected a TCP port number (1-65535)';

// PHC string as written by `Bun.password.hash`: `$argon2id$v=19$m=…,t=…,p=…$<salt>$<hash>`,
// unpadded base64 with at least an 8-byte salt and a 16-byte hash.
const ARGON2_PHC =
  /^\$argon2(?:id|i|d)\$v=19\$m=([0-9]{1,10}),t=([0-9]{1,10}),p=([0-9]{1,3})\$[A-Za-z0-9+/]{11,}\$[A-Za-z0-9+/]{22,}$/;

/**
 * `true` for a complete argon2 PHC hash with parameters argon2 accepts (t >= 1, 1 <= p <= 255,
 * m >= 8p KiB). A `$`-expanded value (unescaped in `.env`) or a truncated paste fails.
 */
export function isWellFormedArgon2Hash(hash: string): boolean {
  const match = ARGON2_PHC.exec(hash);
  if (match === null) return false;
  const [m, t, p] = [match[1], match[2], match[3]].map(Number) as [number, number, number];
  return t >= 1 && p >= 1 && p <= 255 && m >= 8 * p && m <= 4 * 1024 * 1024;
}

// Messages are fixed strings: an env issue must never echo the value (it may be a secret).
export const apiEnvSchema = z.object({
  DATABASE_URL: z.string().refine(
    (value) => {
      try {
        assertDatabaseUrl(value);
        return true;
      } catch {
        return false;
      }
    },
    { message: 'expected a postgres:// connection URL' },
  ),
  API_PORT: z
    .string()
    .regex(/^[0-9]{1,5}$/, PORT_MESSAGE)
    .transform(Number)
    .refine((port) => port >= 1 && port <= 65535, PORT_MESSAGE)
    .optional()
    .transform((port) => port ?? DEFAULT_API_PORT),
  // Loopback by default (SPEC 5.7); only the container (T9) listens on 0.0.0.0.
  API_HOST: z
    .string()
    .regex(/^[A-Za-z0-9.:-]{1,253}$/, 'expected a host name or IP address')
    .default('127.0.0.1'),
  // ADR 0007. Checked structurally at startup: `Bun.password.verify` returns `false` (it does
  // not throw) for a malformed hash, so a bogus value would otherwise only show as failed logins.
  ADMIN_PASSWORD_HASH: z
    .string()
    .refine(isWellFormedArgon2Hash, 'expected an argon2 hash from `bun run hash-password`'),
  SESSION_SECRET: z.string().min(32, 'expected at least 32 characters'),
  // DNS rebinding guard: host names (no port) separated by spaces. The same value feeds Caddy's
  // `host` matcher in the compose stack, so a comma is rejected rather than silently split.
  ALLOWED_HOSTS: z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) return [...DEFAULT_ALLOWED_HOSTS];
      const entries = value.split(/\s+/).filter((entry) => entry !== '');
      const hosts = entries.map(normalizeHostEntry).filter((host): host is string => host !== null);
      if (hosts.length === 0 || hosts.length !== entries.length) {
        ctx.addIssue({ code: 'custom', message: 'expected host names separated by spaces' });
        return z.NEVER;
      }
      return [...new Set(hosts)];
    }),
  COOKIE_SECURE: z
    .enum(['true', 'false'], 'expected true or false')
    .default('false')
    .transform((value) => value === 'true'),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

/** One invalid variable: its name, the Zod issue code and the (value-free) message. */
export interface EnvIssue {
  variable: string;
  code: string;
  message: string;
}

export type ParseEnvResult =
  { success: true; env: ApiEnv } | { success: false; issues: EnvIssue[] };

/**
 * Validates the api environment. On failure only the variable names, Zod codes and messages
 * are returned, never the values: the Zod error object itself is not exposed, and the schema
 * is parsed without `reportInput`.
 */
export function parseApiEnv(source: Readonly<Record<string, string | undefined>>): ParseEnvResult {
  const result = apiEnvSchema.safeParse(source);
  if (result.success) return { success: true, env: result.data };
  return {
    success: false,
    issues: result.error.issues.map((issue) => ({
      variable: String(issue.path[0] ?? '(root)'),
      code: issue.code,
      message: issue.message,
    })),
  };
}
