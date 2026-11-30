import { z } from 'zod';
import { assertDatabaseUrl } from '@agent-studio/db';

// Messages are fixed strings: an env issue must never echo the value (it may be a secret).
export const runnerEnvSchema = z.object({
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
});

export type RunnerEnv = z.infer<typeof runnerEnvSchema>;

/** One invalid variable: its name, the Zod issue code and the (value-free) message. */
export interface EnvIssue {
  variable: string;
  code: string;
  message: string;
}

export type ParseRunnerEnvResult =
  { success: true; env: RunnerEnv } | { success: false; issues: EnvIssue[] };

/**
 * Validates the runner environment. On failure only the variable names, Zod codes and messages
 * are returned, never the values (no Zod error object, no `reportInput`).
 */
export function parseRunnerEnv(
  source: Readonly<Record<string, string | undefined>>,
): ParseRunnerEnvResult {
  const result = runnerEnvSchema.safeParse(source);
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
