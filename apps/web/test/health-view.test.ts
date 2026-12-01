import { describe, expect, test } from 'bun:test';
import {
  CLAUDE_AUTH_CHECK_STATUSES,
  type HealthResponse,
  healthResponseSchema,
  RUNNER_CHECK_STATUSES,
} from '@agent-studio/shared/health';
import {
  HEALTH_TEXTS as T,
  type HealthRow,
  type HealthSnapshot,
  healthErrorView,
  safeAuthMethod,
  safeDateTime,
  splitCodeSpans,
  toHealthView,
} from '../utils/health-view';
import type { BadgeTone } from '../utils/variants';

// Compile-time check: the shared contract fits the structural copy in utils/health-view.ts.
const fitsSnapshot = (health: HealthResponse): HealthSnapshot => health;

type Checks = HealthResponse['checks'];
interface Overrides {
  status?: HealthResponse['status'];
  db?: Partial<Checks['db']>;
  runner?: Partial<Checks['runner']>;
  claudeAuth?: Partial<Checks['claudeAuth']>;
}

const EXPIRES = '2026-12-08T10:00:00.000Z';

function health(o: Overrides = {}): HealthResponse {
  const value: HealthResponse = {
    status: o.status ?? 'ok',
    time: '2026-12-01T10:00:00.000Z',
    checks: {
      db: { status: 'ok', message: null, ...o.db },
      runner: { status: 'ok', lastSeenAt: '2026-12-01T09:59:57.000Z', ageSeconds: 3, ...o.runner },
      claudeAuth: {
        status: 'ok',
        authMethod: 'claude.ai',
        loginExpiresAt: EXPIRES,
        checkedAt: '2026-12-01T09:59:00.000Z',
        message: null,
        ...o.claudeAuth,
      },
    },
  };
  // Fixtures must be valid against the shared schema, so the tests follow the real contract.
  expect(healthResponseSchema.safeParse(value).success).toBe(true);
  return value;
}

const formatDate = (date: Date) => `<${date.toISOString()}>`;

function row(o: Overrides, key: HealthRow['key']): HealthRow {
  const found = toHealthView(fitsSnapshot(health(o)), { formatDate }).rows.find(
    (candidate) => candidate.key === key,
  );
  if (!found) throw new Error(`missing row ${key}`);
  return found;
}

const dbDown = { status: 'down', db: { status: 'error' } } as const;
const noRunner = { lastSeenAt: null, ageSeconds: null };
const noLogin = { authMethod: null, loginExpiresAt: null };

describe('toHealthView', () => {
  test('overall status: ok / degraded / down', () => {
    const overall = (status: HealthResponse['status']) => toHealthView(health({ status })).overall;
    expect(overall('ok')).toEqual({ tone: 'success', text: 'Minden rendben' });
    expect(overall('degraded')).toEqual({ tone: 'warning', text: 'Részleges hiba' });
    expect(overall('down')).toEqual({ tone: 'danger', text: 'Leállt' });
  });

  test('three rows in a fixed order with Hungarian labels', () => {
    expect(toHealthView(health()).rows.map((r) => [r.key, r.label])).toEqual([
      ['db', 'Adatbázis'],
      ['runner', 'Runner'],
      ['claudeAuth', 'Claude CLI bejelentkezés'],
    ]);
  });

  const RUNNER_DOWN = 'A runner nem fut. Indítsd el: `bun run runner`';
  const exp = (tone: BadgeTone, text: string, detail: string | null, hint: string | null) => ({
    badge: { tone, text },
    detail,
    hint,
  });

  test('db: ok, error (the api message is not shown)', () => {
    expect(row({}, 'db')).toMatchObject(exp('success', 'Rendben', null, null));
    const error = row({ ...dbDown, db: { status: 'error', message: 'ECONNREFUSED x' } }, 'db');
    expect(error).toMatchObject(exp('danger', 'Hiba', null, T.dbError));
  });

  test('runner: ok, stale, missing, unknown (DB down)', () => {
    expect(row({}, 'runner')).toMatchObject(exp('success', 'Fut', 'utoljára: 3 mp-e', null));
    expect(row({ runner: { ageSeconds: 0 } }, 'runner').detail).toBe('utoljára: 0 mp-e');
    expect(row({ runner: { status: 'stale', ageSeconds: 42 } }, 'runner')).toMatchObject(
      exp('danger', 'Nem válaszol', 'utoljára: 42 mp-e', RUNNER_DOWN),
    );
    expect(row({ runner: { status: 'missing', ...noRunner } }, 'runner')).toMatchObject(
      exp('danger', 'Nem fut', null, RUNNER_DOWN),
    );
    expect(row({ ...dbDown, runner: { status: 'unknown', ...noRunner } }, 'runner')).toMatchObject(
      exp('neutral', 'Ismeretlen', null, T.unknownBecauseDb),
    );
  });

  test('claude: ok with method and expiry, or expiry only', () => {
    expect(row({}, 'claudeAuth')).toMatchObject(
      exp('success', 'Bejelentkezve', `módszer: claude.ai · lejár: <${EXPIRES}>`, null),
    );
    expect(row({ claudeAuth: { authMethod: null } }, 'claudeAuth').detail).toBe(
      `lejár: <${EXPIRES}>`,
    );
  });

  test('claude: not_logged_in, unsupported_method, error', () => {
    expect(
      row({ claudeAuth: { status: 'not_logged_in', ...noLogin } }, 'claudeAuth'),
    ).toMatchObject(
      exp(
        'danger',
        'Nincs bejelentkezve',
        null,
        'Futtasd a `claude` parancsot a runner gépén, és jelentkezz be',
      ),
    );
    const unsupported = { status: 'unsupported_method', authMethod: 'api_key' } as const;
    expect(
      row({ claudeAuth: { ...unsupported, loginExpiresAt: null } }, 'claudeAuth'),
    ).toMatchObject(exp('warning', 'Nem támogatott mód', 'módszer: api_key', T.claudeUnsupported));
    const error = { status: 'error', message: '/home/x/.claude', ...noLogin } as const;
    expect(row({ claudeAuth: error }, 'claudeAuth')).toMatchObject(
      exp('danger', 'Hiba', null, T.claudeError),
    );
  });

  test('claude: unknown before the first report, and with the DB down', () => {
    expect(row({ claudeAuth: { status: 'unknown', ...noLogin } }, 'claudeAuth')).toMatchObject(
      exp('neutral', 'Ismeretlen', null, T.claudeUnknown),
    );
    expect(
      row({ ...dbDown, claudeAuth: { status: 'unknown', ...noLogin } }, 'claudeAuth').hint,
    ).toBe(T.unknownBecauseDb);
  });

  test('claude: a malformed method or expiry is hidden, not echoed', () => {
    const odd = { authMethod: 'user@example.com <script>', loginExpiresAt: 'next week' };
    expect(row({ claudeAuth: odd }, 'claudeAuth').detail).toBeNull();
  });

  test('every runner and claudeAuth status of the contract has a mapping', () => {
    for (const status of RUNNER_CHECK_STATUSES) {
      expect(row({ runner: { status } }, 'runner').badge.text).not.toBe('');
    }
    for (const status of CLAUDE_AUTH_CHECK_STATUSES) {
      expect(row({ claudeAuth: { status } }, 'claudeAuth').badge.text).not.toBe('');
    }
  });

  test('the default date format is Hungarian', () => {
    expect(toHealthView(health()).rows[2]?.detail).toStartWith(
      'módszer: claude.ai · lejár: 2026. 12.',
    );
  });
});

describe('strict field display', () => {
  test('safeAuthMethod', () => {
    expect(safeAuthMethod('claude.ai')).toBe('claude.ai');
    expect(safeAuthMethod('oauth_token')).toBe('oauth_token');
    for (const value of [null, '', 'a b', 'x'.repeat(65)]) expect(safeAuthMethod(value)).toBeNull();
  });

  test('safeDateTime needs an ISO date-time with offset', () => {
    expect(safeDateTime('2026-12-08T11:00:00+01:00')?.toISOString()).toBe(EXPIRES);
    for (const value of [null, '', '2026-12-08', '2026-12-08T10:00:00', '1765188000000', 'soon']) {
      expect(safeDateTime(value)).toBeNull();
    }
    expect(safeDateTime('2026-13-45T10:00:00Z')).toBeNull();
  });
});

test('healthErrorView: api unavailable and invalid response', () => {
  expect(healthErrorView('unavailable')).toEqual({
    overall: { tone: 'danger', text: 'Nem elérhető' },
    message: T.apiUnavailable,
  });
  expect(healthErrorView('invalid').message).toBe(T.invalidResponse);
});

test('splitCodeSpans: backticks become code segments', () => {
  expect(splitCodeSpans('Indítsd el: `bun run runner`')).toEqual([
    { code: false, text: 'Indítsd el: ' },
    { code: true, text: 'bun run runner' },
  ]);
  expect(splitCodeSpans('`a` és `b`').map((s) => s.code)).toEqual([true, false, true]);
  expect(splitCodeSpans('sima')).toEqual([{ code: false, text: 'sima' }]);
  expect(splitCodeSpans('')).toEqual([]);
});
