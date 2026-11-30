import { describe, expect, test } from 'bun:test';
import { DEFAULT_API_PORT, parseApiEnv } from '../src/env.ts';

// Synthetic values only. The env is always passed explicitly: these tests never read `.env`.
const DB_URL = 'postgres://app:synthetic-pw-000@localhost:5432/agent_studio';

describe('parseApiEnv', () => {
  test('accepts a valid DATABASE_URL and defaults API_PORT to 3001', () => {
    const result = parseApiEnv({ DATABASE_URL: DB_URL });
    expect(result).toEqual({ success: true, env: { DATABASE_URL: DB_URL, API_PORT: 3001 } });
    expect(DEFAULT_API_PORT).toBe(3001);
  });

  test('parses API_PORT and ignores unrelated variables', () => {
    const result = parseApiEnv({ DATABASE_URL: DB_URL, API_PORT: '8081', SESSION_SECRET: 'x' });
    expect(result).toEqual({ success: true, env: { DATABASE_URL: DB_URL, API_PORT: 8081 } });
  });

  test('a missing DATABASE_URL is reported by name', () => {
    const result = parseApiEnv({});
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues).toEqual([
      { variable: 'DATABASE_URL', code: 'invalid_type', message: expect.any(String) },
    ]);
  });

  test.each([
    ['DATABASE_URL', { DATABASE_URL: 'mysql://root:synthetic-pw-000@db/x' }],
    ['DATABASE_URL', { DATABASE_URL: `${DB_URL}\n` }],
    ['DATABASE_URL', { DATABASE_URL: '' }],
    ['API_PORT', { DATABASE_URL: DB_URL, API_PORT: 'synthetic-pw-000' }],
    ['API_PORT', { DATABASE_URL: DB_URL, API_PORT: '0' }],
    ['API_PORT', { DATABASE_URL: DB_URL, API_PORT: '65536' }],
    ['API_PORT', { DATABASE_URL: DB_URL, API_PORT: '' }],
    ['API_PORT', { DATABASE_URL: DB_URL, API_PORT: '30 01' }],
  ])('rejects an invalid %s without echoing any value', (variable, source) => {
    const result = parseApiEnv(source);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues.map((issue) => issue.variable)).toEqual([variable]);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('synthetic-pw-000');
    expect(serialized).not.toContain('mysql');
    expect(serialized).not.toContain('localhost');
    // Only name, code and message: no `input` or other fields from the Zod issue.
    for (const issue of result.issues) {
      expect(Object.keys(issue).sort()).toEqual(['code', 'message', 'variable']);
    }
  });

  test('reports every invalid variable', () => {
    const result = parseApiEnv({ API_PORT: 'x' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.issues.map((issue) => issue.variable).sort()).toEqual([
      'API_PORT',
      'DATABASE_URL',
    ]);
  });
});
