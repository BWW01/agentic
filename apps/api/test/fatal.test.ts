import { describe, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import { installFatalHandlers } from '../src/fatal.ts';
import type { FatalEvent, FatalProcess } from '../src/fatal.ts';
import { memoryLogger } from './helpers.ts';

// Obviously fake values only.
const FAKE_PW = 'fake-pw-t5a';
const FAKE_KEY = 'sk-ant-fakeT5aKey';
const PROBE = fileURLToPath(new URL('./fixtures/fatal-probe.ts', import.meta.url));

function fakeProcess() {
  const listeners = new Map<FatalEvent, (reason: unknown) => void>();
  const exits: number[] = [];
  const proc: FatalProcess = {
    on: (event, listener) => listeners.set(event, listener),
    exit: (code) => void exits.push(code),
  };
  const emit = (event: FatalEvent, reason: unknown) => listeners.get(event)?.(reason);
  return { proc, exits, emit, listeners };
}

describe('process-level fatal handlers (T4 security 8.)', () => {
  test('both events are handled', () => {
    const { proc, listeners } = fakeProcess();
    installFatalHandlers(memoryLogger().logger, proc);
    expect([...listeners.keys()].sort()).toEqual(['uncaughtException', 'unhandledRejection']);
  });

  test.each(['uncaughtException', 'unhandledRejection'] as const)(
    '%s: a redacted fatal log, then exit 1',
    (event) => {
      const mem = memoryLogger();
      const { proc, exits, emit } = fakeProcess();
      installFatalHandlers(mem.logger, proc);
      emit(event, new Error(`boom postgres://app:${FAKE_PW}@db/app ${FAKE_KEY}`));
      expect(exits).toEqual([1]);
      const raw = mem.lines.join('');
      expect(raw).not.toContain(FAKE_PW);
      expect(raw).not.toContain(FAKE_KEY);
      expect(mem.records()[0]).toMatchObject({
        level: 'fatal',
        msg: 'fatal error',
        event,
        err: { type: 'Error', message: expect.stringContaining('boom') },
      });
    },
  );

  test.each<[unknown]>([[FAKE_PW], [{ password: FAKE_PW }], [null], [undefined]])(
    'a non-Error reason (%p) is never logged, only its type',
    (reason) => {
      const mem = memoryLogger();
      const { proc, exits, emit } = fakeProcess();
      installFatalHandlers(mem.logger, proc);
      emit('unhandledRejection', reason);
      expect(exits).toEqual([1]);
      expect(mem.lines.join('')).not.toContain(FAKE_PW);
      expect(mem.records()[0]).toMatchObject({ level: 'fatal', reasonType: expect.any(String) });
    },
  );

  test('a second failure while exiting does not exit twice', () => {
    const { proc, exits, emit } = fakeProcess();
    installFatalHandlers(memoryLogger().logger, proc);
    emit('unhandledRejection', new Error('first'));
    emit('uncaughtException', new Error('second'));
    expect(exits).toEqual([1]);
  });

  test.each(['reject', 'reject-string', 'throw'])(
    'a real Bun process (%s): exit 1, redacted JSON on stdout, nothing on stderr',
    async (mode) => {
      const child = Bun.spawn([process.execPath, '--no-env-file', PROBE, mode], {
        env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', LOG_LEVEL: 'info' },
        stdout: 'pipe',
        stderr: 'pipe',
      });
      expect(await child.exited).toBe(1);
      const stdout = await new Response(child.stdout).text();
      expect(await new Response(child.stderr).text()).toBe('');
      expect(stdout).not.toContain(FAKE_PW);
      expect(stdout).not.toContain(FAKE_KEY);
      const line = JSON.parse(stdout.trim().split('\n')[0] ?? '{}') as Record<string, unknown>;
      expect(line).toMatchObject({ level: 'fatal', msg: 'fatal error', name: 'fatal-probe' });
    },
    15_000,
  );
});
