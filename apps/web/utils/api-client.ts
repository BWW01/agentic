// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.

/**
 * Error codes the client produces itself, when the response is not in the SPEC 6 error format
 * (e.g. the dev proxy or Caddy answers 502/503 with HTML because the api is down).
 */
export const CLIENT_ERROR_CODES = {
  /** fetch rejected: no connection, DNS, CORS, aborted. */
  network: 'NETWORK_ERROR',
  /** 502/503/504 without a SPEC error body: a proxy in front of a stopped api. */
  unavailable: 'SERVICE_UNAVAILABLE',
  /** Any other non-2xx status without a SPEC error body. */
  http: 'HTTP_ERROR',
  /** 2xx, but the body is not JSON (or not the expected shape). */
  invalidResponse: 'INVALID_RESPONSE',
} as const;

/** A failed api call. `status` is 0 when no HTTP response arrived. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  /** The parsed JSON body of the failed response, if any (e.g. a 503 `/health` body). */
  readonly body: unknown;
  /** Seconds from a `Retry-After` header given in seconds, otherwise null. */
  readonly retryAfterSeconds: number | null;

  constructor(init: {
    status: number;
    code: string;
    message: string;
    details?: unknown;
    body?: unknown;
    retryAfterSeconds?: number | null;
  }) {
    super(init.message);
    this.status = init.status;
    this.code = init.code;
    this.details = init.details;
    this.body = init.body;
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

interface SpecError {
  code: string;
  message: string;
  details?: unknown;
}

const ERROR_CODE = /^[A-Z][A-Z0-9_]*$/;

/**
 * The `error` object of a SPEC 6 error body (`{ error: { code, message, details? } }`),
 * or null. Mirrors `errorResponseSchema` in `@agent-studio/shared` without importing Zod.
 */
export function readSpecError(body: unknown): SpecError | null {
  if (!isRecord(body) || !isRecord(body.error)) return null;
  const { code, message, details } = body.error;
  if (typeof code !== 'string' || !ERROR_CODE.test(code)) return null;
  if (typeof message !== 'string' || message === '') return null;
  return details === undefined ? { code, message } : { code, message, details };
}

/** Parses a `Retry-After` header given in seconds; HTTP dates are ignored (null). */
export function parseRetryAfter(value: string | null): number | null {
  if (value === null || !/^\d{1,6}$/.test(value.trim())) return null;
  return Number(value.trim());
}

/** Maps a non-2xx response to an {@link ApiError}: SPEC errors keep their code, others get one. */
export function toApiError(status: number, body: unknown, retryAfter: string | null = null) {
  const retryAfterSeconds = parseRetryAfter(retryAfter);
  const spec = readSpecError(body);
  if (spec) return new ApiError({ status, ...spec, body, retryAfterSeconds });
  const unavailable = status === 502 || status === 503 || status === 504;
  return new ApiError({
    status,
    code: unavailable ? CLIENT_ERROR_CODES.unavailable : CLIENT_ERROR_CODES.http,
    message: unavailable ? 'The api is unavailable' : `Unexpected HTTP status ${status}`,
    body,
    retryAfterSeconds,
  });
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface ApiClientOptions {
  /** Same-origin prefix (ADR 0007): the dev proxy and Caddy strip it before the api. */
  baseUrl?: string;
  /** Called on every 401 except for `/auth/login` (a wrong password is not a lost session). */
  onUnauthorized?: (error: ApiError) => void;
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Serialized as JSON. */
  body?: unknown;
  signal?: AbortSignal;
}

export interface ApiClient {
  /** Resolves with the parsed JSON body (null for an empty body); rejects with an ApiError. */
  request(path: string, options?: RequestOptions): Promise<unknown>;
}

export const LOGIN_PATH = '/auth/login';

export function createApiClient(fetchFn: FetchLike, options: ApiClientOptions = {}): ApiClient {
  const baseUrl = options.baseUrl ?? '/api';
  return {
    async request(path, { method = 'GET', body, signal } = {}) {
      const headers: Record<string, string> = { accept: 'application/json' };
      if (body !== undefined) headers['content-type'] = 'application/json';
      let response: Response;
      try {
        response = await fetchFn(`${baseUrl}${path}`, {
          method,
          headers,
          // The session is an HttpOnly cookie on the same origin (ADR 0007).
          credentials: 'same-origin',
          body: body === undefined ? undefined : JSON.stringify(body),
          signal,
        });
      } catch {
        // The underlying error is not passed on: it could echo the request.
        throw new ApiError({
          status: 0,
          code: CLIENT_ERROR_CODES.network,
          message: 'Network error',
        });
      }
      const parsed = await readJson(response);
      if (!response.ok) {
        const error = toApiError(
          response.status,
          parsed.ok ? parsed.value : undefined,
          response.headers.get('retry-after'),
        );
        if (response.status === 401 && path !== LOGIN_PATH) options.onUnauthorized?.(error);
        throw error;
      }
      if (!parsed.ok) {
        throw new ApiError({
          status: response.status,
          code: CLIENT_ERROR_CODES.invalidResponse,
          message: 'The response is not JSON',
        });
      }
      return parsed.value;
    },
  };
}

async function readJson(response: Response): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const text = await response.text().catch(() => null);
  if (text === '') return { ok: true, value: null };
  try {
    if (text !== null) return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    // Not JSON (e.g. a proxy's HTML error page).
  }
  return { ok: false };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
