import { describe, expect, test } from 'bun:test';
import {
  CLAUDE_AUTH_MESSAGES,
  CLAUDE_AUTH_STATUS_ARGV,
  CLAUDE_AUTH_TIMEOUT_MS,
  checkClaudeAuth,
} from '../src/claude-auth.ts';
import type { CommandOptions, CommandResult, CommandRunner } from '../src/exec.ts';

// Synthetic `claude auth status --json` output: the documented field names, no real account data.
const SYNTHETIC_EMAIL = 'synthetic-user@example.invalid';
const SYNTHETIC_ORG = 'synthetic-org-name';
const SYNTHETIC_DIR = '/home/synthetic/.claude';

function statusJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    loggedIn: true,
    authMethod: 'claude.ai',
    apiProvider: 'firstParty',
    email: SYNTHETIC_EMAIL,
    orgId: '00000000-0000-0000-0000-000000000000',
    orgName: SYNTHETIC_ORG,
    subscriptionType: 'synthetic',
    configDirectory: SYNTHETIC_DIR,
    projectsDirectory: `${SYNTHETIC_DIR}/projects`,
    loginExpiresAt: '2026-12-20T17:04:11.000Z',
    ...overrides,
  });
}

const NOW = new Date('2026-11-30T12:00:00.000Z');
const CHECKED_AT = NOW.toISOString();

interface Call {
  argv: readonly string[];
  options: CommandOptions;
}

/** A {@link CommandRunner} answering with a fixed result (or rejection) and recording calls. */
function fakeExec(answer: CommandResult | (() => Promise<CommandResult>)): {
  exec: CommandRunner;
  calls: Call[];
} {
  const calls: Call[] = [];
  const exec: CommandRunner = (argv, options) => {
    calls.push({ argv, options });
    return typeof answer === 'function' ? answer() : Promise.resolve(answer);
  };
  return { exec, calls };
}

const exit = (exitCode: number | null, stdout = ''): CommandResult => ({
  exitCode,
  stdout,
  timedOut: false,
});

function check(exec: CommandRunner, env: Record<string, string | undefined> = {}) {
  return checkClaudeAuth(exec, { env, now: () => NOW });
}

function enoent(): Promise<never> {
  return Promise.reject(
    Object.assign(new Error('Executable not found: "claude"'), { code: 'ENOENT' }),
  );
}

describe('checkClaudeAuth: the command', () => {
  test('runs `claude auth status --json` as an argv array, without ANTHROPIC_API_KEY, 10 s timeout', async () => {
    const { exec, calls } = fakeExec(exit(0, statusJson()));
    const env = { PATH: '/usr/bin', HOME: '/home/synthetic', ANTHROPIC_API_KEY: 'synthetic-key' };

    await check(exec, env);

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.argv).toEqual(['claude', 'auth', 'status', '--json']);
    expect(call?.argv).toBe(CLAUDE_AUTH_STATUS_ARGV);
    expect(call?.options.timeoutMs).toBe(10_000);
    expect(CLAUDE_AUTH_TIMEOUT_MS).toBe(10_000);
    expect(call?.options.env).toEqual({ PATH: '/usr/bin', HOME: '/home/synthetic' });
    // The caller's env is not modified.
    expect(env.ANTHROPIC_API_KEY).toBe('synthetic-key');
  });

  test('passes the abort signal through', async () => {
    const { exec, calls } = fakeExec(exit(0, statusJson()));
    const controller = new AbortController();
    await checkClaudeAuth(exec, { env: {}, signal: controller.signal });
    expect(calls[0]?.options.signal).toBe(controller.signal);
  });

  test('defaults to process.env (without ANTHROPIC_API_KEY) and the current time', async () => {
    const { exec, calls } = fakeExec(exit(1));
    const before = Date.now();
    const result = await checkClaudeAuth(exec);
    expect(Date.parse(result.checkedAt)).toBeGreaterThanOrEqual(before);
    expect(calls[0]?.options.env.PATH).toBe(process.env.PATH ?? '');
    expect('ANTHROPIC_API_KEY' in (calls[0]?.options.env ?? {})).toBe(false);
  });
});

describe('checkClaudeAuth: mapping (ADR 0005)', () => {
  test('exit 0 + claude.ai -> ok', async () => {
    expect(await check(fakeExec(exit(0, statusJson())).exec)).toEqual({
      status: 'ok',
      authMethod: 'claude.ai',
      loginExpiresAt: '2026-12-20T17:04:11.000Z',
      checkedAt: CHECKED_AT,
      message: null,
    });
  });

  test('exit 0 + oauth_token -> ok', async () => {
    const stdout = statusJson({ authMethod: 'oauth_token', loginExpiresAt: null });
    expect(await check(fakeExec(exit(0, stdout)).exec)).toEqual({
      status: 'ok',
      authMethod: 'oauth_token',
      loginExpiresAt: null,
      checkedAt: CHECKED_AT,
      message: null,
    });
  });

  for (const method of ['api_key', 'api_key_helper', 'third_party', 'none']) {
    test(`exit 0 + ${method} -> unsupported_method`, async () => {
      const stdout = statusJson({ authMethod: method, loginExpiresAt: null });
      expect(await check(fakeExec(exit(0, stdout)).exec)).toEqual({
        status: 'unsupported_method',
        authMethod: method,
        loginExpiresAt: null,
        checkedAt: CHECKED_AT,
        message: CLAUDE_AUTH_MESSAGES.unsupportedMethod,
      });
    });
  }

  test('exit 1 -> not_logged_in (output not needed)', async () => {
    const stdout = statusJson({ loggedIn: false, authMethod: 'none', loginExpiresAt: null });
    for (const result of [exit(1, stdout), exit(1, ''), exit(1, 'not json')]) {
      expect(await check(fakeExec(result).exec)).toEqual({
        status: 'not_logged_in',
        authMethod: null,
        loginExpiresAt: null,
        checkedAt: CHECKED_AT,
        message: CLAUDE_AUTH_MESSAGES.notLoggedIn,
      });
    }
  });

  test('ENOENT (no claude binary) -> error', async () => {
    expect(await check(fakeExec(enoent).exec)).toEqual({
      status: 'error',
      authMethod: null,
      loginExpiresAt: null,
      checkedAt: CHECKED_AT,
      message: CLAUDE_AUTH_MESSAGES.notFound,
    });
  });

  test('any other start failure -> error, without the error text', async () => {
    const exec = fakeExec(() => Promise.reject(new Error(`EACCES ${SYNTHETIC_DIR}`))).exec;
    const result = await check(exec);
    expect(result).toMatchObject({ status: 'error', message: CLAUDE_AUTH_MESSAGES.spawnFailed });
    expect(JSON.stringify(result)).not.toContain(SYNTHETIC_DIR);
  });

  test('timeout -> error', async () => {
    const result = await check(fakeExec({ exitCode: null, stdout: '', timedOut: true }).exec);
    expect(result).toEqual({
      status: 'error',
      authMethod: null,
      loginExpiresAt: null,
      checkedAt: CHECKED_AT,
      message: CLAUDE_AUTH_MESSAGES.timedOut,
    });
  });

  test('a timeout wins over a (late) exit code', async () => {
    const result = await check(
      fakeExec({ exitCode: 0, stdout: statusJson(), timedOut: true }).exec,
    );
    expect(result.status).toBe('error');
    expect(result.message).toBe(CLAUDE_AUTH_MESSAGES.timedOut);
  });

  for (const [name, stdout] of [
    ['empty output', ''],
    ['truncated JSON', statusJson().slice(0, 40)],
    ['plain text', 'Logged in as synthetic-user@example.invalid'],
    ['JSON null', 'null'],
    ['JSON array', '[]'],
    ['no authMethod', JSON.stringify({ loggedIn: true, email: SYNTHETIC_EMAIL })],
    ['non-string authMethod', JSON.stringify({ authMethod: 1 })],
  ] as const) {
    test(`exit 0 + invalid output (${name}) -> error, the output is not stored`, async () => {
      const result = await check(fakeExec(exit(0, stdout)).exec);
      expect(result).toEqual({
        status: 'error',
        authMethod: null,
        loginExpiresAt: null,
        checkedAt: CHECKED_AT,
        message: CLAUDE_AUTH_MESSAGES.invalidOutput,
      });
    });
  }

  for (const code of [2, 127, null]) {
    test(`exit ${String(code)} -> error`, async () => {
      const result = await check(fakeExec(exit(code, statusJson())).exec);
      expect(result).toMatchObject({
        status: 'error',
        authMethod: null,
        message: CLAUDE_AUTH_MESSAGES.unexpectedExit,
      });
    });
  }
});

describe('checkClaudeAuth: field whitelist', () => {
  test('only status, authMethod, loginExpiresAt, checkedAt and message are kept', async () => {
    const result = await check(fakeExec(exit(0, statusJson())).exec);
    expect(Object.keys(result).sort()).toEqual([
      'authMethod',
      'checkedAt',
      'loginExpiresAt',
      'message',
      'status',
    ]);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(SYNTHETIC_EMAIL);
    expect(serialized).not.toContain('example.invalid');
    expect(serialized).not.toContain(SYNTHETIC_ORG);
    expect(serialized).not.toContain(SYNTHETIC_DIR);
  });

  test('an e-mail in a whitelisted field is not stored either', async () => {
    const stdout = statusJson({ authMethod: SYNTHETIC_EMAIL, loginExpiresAt: SYNTHETIC_EMAIL });
    const result = await check(fakeExec(exit(0, stdout)).exec);
    expect(result).toMatchObject({ status: 'unsupported_method', authMethod: null });
    expect(result.loginExpiresAt).toBeNull();
    expect(JSON.stringify(result)).not.toContain(SYNTHETIC_EMAIL);
  });

  test('an unusual authMethod is mapped but stored as null', async () => {
    const result = await check(fakeExec(exit(0, statusJson({ authMethod: 'a b/c' }))).exec);
    expect(result).toMatchObject({ status: 'unsupported_method', authMethod: null });
  });

  test('loginExpiresAt: a strict ISO date-time (normalized to UTC) or null', async () => {
    const cases: [unknown, string | null][] = [
      ['2026-12-20T17:04:11.000Z', '2026-12-20T17:04:11.000Z'],
      ['2026-12-20T17:04:11Z', '2026-12-20T17:04:11.000Z'],
      ['2026-12-20T18:04:11+01:00', '2026-12-20T17:04:11.000Z'],
      [null, null],
      [undefined, null],
      ['2026-12-20', null],
      ['between 2026-11-20 and 2026-11-23', null],
      ['2026-13-45T99:00:00Z', null],
      [1_797_000_000_000, null],
      [{ at: '2026-12-20T17:04:11.000Z' }, null],
    ];
    for (const [input, expected] of cases) {
      const stdout = statusJson({ loginExpiresAt: input });
      const result = await check(fakeExec(exit(0, stdout)).exec);
      expect({ input, value: result.loginExpiresAt }).toEqual({ input, value: expected });
    }
  });

  test('checkedAt is an ISO date-time from the injected clock', async () => {
    const result = await check(fakeExec(exit(1)).exec);
    expect(result.checkedAt).toBe('2026-11-30T12:00:00.000Z');
  });
});
