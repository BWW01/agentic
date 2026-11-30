/** A process environment as read from `process.env`. */
export type EnvSource = Readonly<Record<string, string | undefined>>;

/** The variable removed in subscription mode (SPEC 7.5). */
export const API_KEY_VARIABLE = 'ANTHROPIC_API_KEY';

/**
 * SPEC 7.5 subscription mode: a copy of `env` without `ANTHROPIC_API_KEY`, so that the `claude`
 * CLI (and, from M3, the Agent SDK) uses the login of the runner host instead of an API key.
 * The input is never modified; variables with an `undefined` value are left out of the copy.
 */
export function buildSubscriptionEnv(env: EnvSource): Record<string, string> {
  const copy: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && name !== API_KEY_VARIABLE) copy[name] = value;
  }
  return copy;
}
