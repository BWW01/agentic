import { describe, expect, test } from 'bun:test';
import { parseRunnerEnv } from '../src/env.ts';

const SYNTHETIC_PW = 'synthetic-pw-000';

describe('parseRunnerEnv', () => {
  test('accepts a postgres DATABASE_URL', () => {
    const url = `postgres://app:${SYNTHETIC_PW}@127.0.0.1:5432/agent_studio`;
    expect(parseRunnerEnv({ DATABASE_URL: url })).toEqual({
      success: true,
      env: { DATABASE_URL: url },
    });
  });

  test('DATABASE_URL is required', () => {
    const result = parseRunnerEnv({});
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues.map((issue) => issue.variable)).toEqual(['DATABASE_URL']);
  });

  test('an invalid DATABASE_URL is named without its value', () => {
    const result = parseRunnerEnv({ DATABASE_URL: `mysql://root:${SYNTHETIC_PW}@db/app` });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues).toEqual([
      {
        variable: 'DATABASE_URL',
        code: 'custom',
        message: 'expected a postgres:// connection URL',
      },
    ]);
    expect(JSON.stringify(result)).not.toContain(SYNTHETIC_PW);
  });

  test('other variables (e.g. ANTHROPIC_API_KEY) are not part of the parsed env', () => {
    const result = parseRunnerEnv({
      DATABASE_URL: 'postgres://app@127.0.0.1/agent_studio',
      ANTHROPIC_API_KEY: 'synthetic-api-key-000',
    });
    expect(result).toEqual({
      success: true,
      env: { DATABASE_URL: 'postgres://app@127.0.0.1/agent_studio' },
    });
  });
});
