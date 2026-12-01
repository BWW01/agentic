// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.
import type { BadgeTone } from './variants';

// Structural copy of `HealthResponse` (`@agent-studio/shared/health`, ADR 0005). `utils/` may
// not import packages; test/health-view.test.ts checks at compile time that the shared type
// is assignable to this one. The response itself is validated with the shared Zod schema.
export interface HealthSnapshot {
  status: 'ok' | 'degraded' | 'down';
  checks: {
    db: { status: 'ok' | 'error' };
    runner: {
      status: 'ok' | 'stale' | 'missing' | 'unknown';
      ageSeconds: number | null;
    };
    claudeAuth: {
      status: 'ok' | 'not_logged_in' | 'unsupported_method' | 'error' | 'unknown';
      authMethod: string | null;
      loginExpiresAt: string | null;
    };
  };
}

export interface HealthBadge {
  tone: BadgeTone;
  text: string;
}

export interface HealthRow {
  key: 'db' | 'runner' | 'claudeAuth';
  label: string;
  badge: HealthBadge;
  /** Secondary facts (age, auth method, expiry), or null. */
  detail: string | null;
  /** What to do, or null when all is well. May contain `code` spans in backticks. */
  hint: string | null;
}

export interface HealthView {
  overall: HealthBadge;
  rows: HealthRow[];
}

/** Exact texts of the T8 acceptance criteria (docs/plan/M0.md) and SPEC 7.5. */
export const HEALTH_TEXTS = {
  runnerDown: 'A runner nem fut. Indítsd el: `bun run runner`',
  claudeNotLoggedIn: 'Futtasd a `claude` parancsot a runner gépén, és jelentkezz be',
  claudeUnsupported:
    'A `claude` CLI nem előfizetéses (claude.ai) fiókkal van bejelentkezve a runner gépén, ' +
    'ezért az előfizetéses mód nem használható. Jelentkezz ki, majd a `claude` paranccsal ' +
    'jelentkezz be a claude.ai fiókoddal.',
  claudeError:
    'Nem sikerült lekérdezni a `claude` CLI bejelentkezési állapotát a runner gépén. ' +
    'Ellenőrizd, hogy a `claude` parancs telepítve van-e.',
  claudeUnknown: 'A bejelentkezés állapota nem ismert (a runner még nem jelentett).',
  dbError: 'Az adatbázis nem érhető el. Ellenőrizd, hogy fut-e a `db` szolgáltatás.',
  unknownBecauseDb: 'Az adatbázis nélkül nem állapítható meg.',
  apiUnavailable: 'Az API nem érhető el. Ellenőrizd, hogy fut-e az `api` szolgáltatás.',
  invalidResponse: 'Az API váratlan választ adott a `/health` kérésre.',
} as const;

const OVERALL: Record<HealthSnapshot['status'], HealthBadge> = {
  ok: { tone: 'success', text: 'Minden rendben' },
  degraded: { tone: 'warning', text: 'Részleges hiba' },
  down: { tone: 'danger', text: 'Leállt' },
};

// The api already whitelists this shape (apps/api/src/health/evaluate.ts); the UI checks again
// and hides anything else instead of echoing it (PROGRESS.md T8 item: strict display).
const AUTH_METHOD = /^[A-Za-z0-9._-]{1,64}$/;
const ISO_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** The auth method if it has the expected shape, otherwise null. */
export function safeAuthMethod(value: string | null): string | null {
  return value !== null && AUTH_METHOD.test(value) ? value : null;
}

/** The instant of an ISO 8601 date-time with offset, otherwise null. */
export function safeDateTime(value: string | null): Date | null {
  if (value === null || !ISO_DATE_TIME.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time) : null;
}

/** Hungarian date and time in the browser's time zone, e.g. `2026. 12. 08. 10:30`. */
export function formatHuDateTime(date: Date): string {
  return new Intl.DateTimeFormat('hu-HU', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

export interface HealthViewOptions {
  formatDate?: (date: Date) => string;
}

type Look = { badge: HealthBadge; hint: string | null };
type Checks = HealthSnapshot['checks'];
const look = (tone: BadgeTone, text: string, hint: string | null): Look => ({
  badge: { tone, text },
  hint,
});

const DB: Record<Checks['db']['status'], Look> = {
  ok: look('success', 'Rendben', null),
  error: look('danger', 'Hiba', HEALTH_TEXTS.dbError),
};

// `unknown` only happens when the DB is down (ADR 0005).
const RUNNER: Record<Checks['runner']['status'], Look> = {
  ok: look('success', 'Fut', null),
  stale: look('danger', 'Nem válaszol', HEALTH_TEXTS.runnerDown),
  missing: look('danger', 'Nem fut', HEALTH_TEXTS.runnerDown),
  unknown: look('neutral', 'Ismeretlen', HEALTH_TEXTS.unknownBecauseDb),
};

const CLAUDE: Record<Checks['claudeAuth']['status'], Look> = {
  ok: look('success', 'Bejelentkezve', null),
  not_logged_in: look('danger', 'Nincs bejelentkezve', HEALTH_TEXTS.claudeNotLoggedIn),
  unsupported_method: look('warning', 'Nem támogatott mód', HEALTH_TEXTS.claudeUnsupported),
  error: look('danger', 'Hiba', HEALTH_TEXTS.claudeError),
  unknown: look('neutral', 'Ismeretlen', HEALTH_TEXTS.claudeUnknown),
};

function runnerAge(ageSeconds: number | null): string | null {
  return ageSeconds !== null && Number.isInteger(ageSeconds) && ageSeconds >= 0
    ? `utoljára: ${ageSeconds} mp-e`
    : null;
}

function claudeFacts(auth: Checks['claudeAuth'], formatDate: (date: Date) => string) {
  const method = safeAuthMethod(auth.authMethod);
  const expiresAt = safeDateTime(auth.loginExpiresAt);
  const facts = [
    method === null ? null : `módszer: ${method}`,
    expiresAt === null ? null : `lejár: ${formatDate(expiresAt)}`,
  ].filter((fact) => fact !== null);
  return facts.length > 0 ? facts.join(' · ') : null;
}

/**
 * Maps a `/health` response to what the HealthCard shows. Fixed Hungarian texts only: the
 * free-text `message` fields of the response are never displayed.
 */
export function toHealthView(health: HealthSnapshot, options: HealthViewOptions = {}): HealthView {
  const formatDate = options.formatDate ?? formatHuDateTime;
  const { db, runner, claudeAuth } = health.checks;
  const claude = CLAUDE[claudeAuth.status];
  return {
    overall: OVERALL[health.status],
    rows: [
      { key: 'db', label: 'Adatbázis', ...DB[db.status], detail: null },
      {
        key: 'runner',
        label: 'Runner',
        ...RUNNER[runner.status],
        detail: runnerAge(runner.ageSeconds),
      },
      {
        key: 'claudeAuth',
        label: 'Claude CLI bejelentkezés',
        badge: claude.badge,
        // Without a DB the runner's report cannot be read at all.
        hint:
          claudeAuth.status === 'unknown' && db.status !== 'ok'
            ? HEALTH_TEXTS.unknownBecauseDb
            : claude.hint,
        detail: claudeFacts(claudeAuth, formatDate),
      },
    ],
  };
}

/** What the card shows when `/health` could not be read at all. */
export function healthErrorView(kind: 'unavailable' | 'invalid'): {
  overall: HealthBadge;
  message: string;
} {
  return {
    overall: { tone: 'danger', text: 'Nem elérhető' },
    message: kind === 'unavailable' ? HEALTH_TEXTS.apiUnavailable : HEALTH_TEXTS.invalidResponse,
  };
}

export type TextSegment = { code: boolean; text: string };

/** Splits a hint into plain and `code` segments (backtick-delimited) for rendering. */
export function splitCodeSpans(text: string): TextSegment[] {
  return text
    .split('`')
    .map((part, index) => ({ code: index % 2 === 1, text: part }))
    .filter((segment) => segment.text !== '');
}
