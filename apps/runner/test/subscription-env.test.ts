import { describe, expect, test } from 'bun:test';
import { buildSubscriptionEnv } from '../src/subscription-env.ts';

describe('buildSubscriptionEnv', () => {
  test('returns a copy without ANTHROPIC_API_KEY and leaves the input unchanged', () => {
    const env = {
      PATH: '/usr/bin',
      HOME: '/home/synthetic',
      ANTHROPIC_API_KEY: 'synthetic-api-key-000',
    };
    const snapshot = { ...env };

    const result = buildSubscriptionEnv(env);

    expect(result).toEqual({ PATH: '/usr/bin', HOME: '/home/synthetic' });
    expect('ANTHROPIC_API_KEY' in result).toBe(false);
    expect(result).not.toBe(env);
    expect(env).toEqual(snapshot);
  });

  test('an empty ANTHROPIC_API_KEY is removed too', () => {
    expect(buildSubscriptionEnv({ ANTHROPIC_API_KEY: '', PATH: '/bin' })).toEqual({ PATH: '/bin' });
  });

  test('drops undefined values and keeps everything else', () => {
    const result = buildSubscriptionEnv({ A: 'a', B: undefined, CLAUDE_CONFIG_DIR: '/x' });
    expect(result).toEqual({ A: 'a', CLAUDE_CONFIG_DIR: '/x' });
  });

  test('changing the copy does not touch the input', () => {
    const env: Record<string, string | undefined> = { PATH: '/bin' };
    const result = buildSubscriptionEnv(env);
    result.PATH = '/changed';
    result.ANTHROPIC_API_KEY = 'synthetic';
    expect(env).toEqual({ PATH: '/bin' });
  });
});
