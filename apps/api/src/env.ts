import { z } from 'zod';
import { assertDatabaseUrl } from '@agent-studio/db';

export const DEFAULT_API_PORT = 3001;

const PORT_MESSAGE = 'expected a TCP port number (1-65535)';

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
  // ADR 0007. A `$`-expanded value (unescaped in `.env`) no longer starts with `$argon2`.
  ADMIN_PASSWORD_HASH: z
    .string()
    .regex(
      /^\$argon2(id|i|d)\$[A-Za-z0-9$=,+/]+$/,
      'expected an argon2 hash from `bun run hash-password`',
    ),
  SESSION_SECRET: z.string().min(32, 'expected at least 32 characters'),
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
