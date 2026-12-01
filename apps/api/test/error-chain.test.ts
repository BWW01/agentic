import { describe, expect, test } from 'bun:test';
import { createApp } from '../src/app.ts';
import { installFatalHandlers } from '../src/fatal.ts';
import type { FatalEvent } from '../src/fatal.ts';
import { API_ERROR_CODES } from '@agent-studio/shared';
import type { ApiErrorCode } from '@agent-studio/shared';
import { causeChain, clientErrorFor, loggableError } from '../src/middleware/error.ts';
import { fakeHealthRepository, memoryLogger, testAuth, withSession } from './helpers.ts';

// Obviously fake value only.
const FAKE = 'hunter2fakeT5chain';

async function parseError(): Promise<SyntaxError> {
  try {
    JSON.parse(`{"password": ${FAKE}}`);
  } catch (err) {
    return err as SyntaxError;
  }
  throw new Error('unreachable');
}

function appThrowing(make: () => Promise<unknown>) {
  const mem = memoryLogger();
  const { auth, cookie } = testAuth();
  const app = createApp({ healthRepository: fakeHealthRepository({}), auth, logger: mem.logger });
  app.get('/throw', async () => {
    throw await make();
  });
  return { app: withSession(app, cookie), mem };
}

describe('cause chain (T5a security 2.)', () => {
  test('causeChain is bounded and stops on cycles', () => {
    const a = new Error('a');
    const b = new Error('b', { cause: a });
    a.cause = b;
    expect(causeChain(b)).toEqual([b, a]);
    let deep: Error = new Error('0');
    for (let i = 1; i < 20; i += 1) deep = new Error(String(i), { cause: deep });
    expect(causeChain(deep)).toHaveLength(8);
  });

  test('a wrapped SyntaxError is logged by types only', async () => {
    const wrapped = new Error('bad body', { cause: await parseError() });
    expect(loggableError(wrapped)).toEqual({ types: ['Error', 'SyntaxError'] });
    const plain = new Error('plain');
    expect(loggableError(plain)).toBe(plain);
  });

  test('error handler: a SyntaxError in the cause chain does not reach the log', async () => {
    const { app, mem } = appThrowing(
      async () =>
        new Error('wrapped', { cause: new TypeError('x', { cause: await parseError() }) }),
    );
    const res = await app.request('/throw');
    expect(res.status).toBe(500);
    expect(mem.lines.join('')).not.toContain(FAKE);
    expect(mem.records()[0]).toMatchObject({
      level: 'error',
      err: { types: ['Error', 'TypeError', 'SyntaxError'] },
    });
  });

  test('fatal handler: a SyntaxError in the cause chain does not reach the log', async () => {
    const mem = memoryLogger();
    const listeners = new Map<FatalEvent, (reason: unknown) => void>();
    installFatalHandlers(mem.logger, { on: (e, l) => listeners.set(e, l), exit: () => {} });
    listeners.get('unhandledRejection')?.(new Error('wrapped', { cause: await parseError() }));
    expect(mem.lines.join('')).not.toContain(FAKE);
    expect(mem.records()[0]).toMatchObject({ level: 'fatal', err: { types: expect.any(Array) } });
  });
});

describe('aborted requests (T5a security 1.)', () => {
  test('an AbortError is logged at debug level with its type only, never as an error', async () => {
    const { app, mem } = appThrowing(
      async () => new DOMException(`The operation was aborted ${FAKE}`, 'AbortError'),
    );
    const res = await app.request('/throw');
    expect(res.status).toBe(500);
    const records = mem.records();
    expect(records).toEqual([
      expect.objectContaining({ level: 'debug', msg: 'request aborted', errType: 'AbortError' }),
    ]);
    expect(mem.lines.join('')).not.toContain(FAKE);
  });
});

describe('error codes (ADR 0009)', () => {
  test('every code the api maps a status to is in the shared list', () => {
    for (const status of [400, 401, 403, 404, 409, 413, 415, 429]) {
      expect(API_ERROR_CODES).toContain(clientErrorFor(status).code as ApiErrorCode);
    }
  });
});
