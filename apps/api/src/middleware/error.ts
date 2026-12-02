import type { Context, ErrorHandler, MiddlewareHandler, NotFoundHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import { apiError } from '@agent-studio/shared';
import type { ApiErrorCode, Logger } from '@agent-studio/shared';

export const INTERNAL_MESSAGE = 'Belső szerverhiba';
export const NOT_FOUND_MESSAGE = 'A kért útvonal nem található';
export const VALIDATION_MESSAGE = 'Érvénytelen bemenet';
export const INVALID_JSON_MESSAGE = 'A kérés törzse nem érvényes JSON';

/** A Zod issue as returned in `details`: never the input value, only where and what. */
export interface ValidationIssue {
  path: (string | number)[];
  code: string;
  message: string;
}

export function validationDetails(error: z.core.$ZodError): ValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map((segment) => (typeof segment === 'number' ? segment : String(segment))),
    code: issue.code,
    message: issue.message,
  }));
}

/** SPEC 6.: unknown routes answer with the common error format. */
export const notFoundHandler: NotFoundHandler = (c) =>
  c.json(apiError('NOT_FOUND', NOT_FOUND_MESSAGE), 404);

/**
 * Hono only passes `Error` instances to `onError`; anything else thrown (a string, an object)
 * would escape `app.fetch`. This first middleware turns such values into a plain `Error`
 * (without the value itself, which may hold anything) so they reach the error handler too.
 */
export const normalizeThrown: MiddlewareHandler = async (_c, next) => {
  try {
    await next();
  } catch (err) {
    if (err instanceof Error) throw err;
    // The thrown value is deliberately not attached as `cause`: it may be anything (a secret
    // string, a request object), and the error handler logs the error with its cause chain.
    // eslint-disable-next-line preserve-caught-error -- see above
    throw new Error(`non-Error value thrown (${typeof err})`);
  }
};

/** A rejected request: 400 `VALIDATION_ERROR`. Thrown only by request parsing helpers. */
export class RequestValidationError extends Error {
  readonly details: ValidationIssue[] | undefined;

  constructor(message: string, details?: ValidationIssue[]) {
    super(message);
    this.name = 'RequestValidationError';
    this.details = details;
  }
}

/**
 * Reads and validates a JSON request body. Routes must use this instead of `c.req.json()`:
 * - a content type other than `application/json` is 415 `UNSUPPORTED_MEDIA_TYPE`, unread;
 * - malformed JSON is a {@link RequestValidationError} without the parser text, which quotes
 *   the body (`Unexpected identifier "…"`) and must reach neither the response nor the log;
 * - a schema failure is a {@link RequestValidationError} with the issues in `details`.
 * Only these give 400: a `ZodError` from any other `.parse()` is an internal error (500).
 */
export async function parseJsonBody<S extends z.ZodType>(
  c: Context,
  schema: S,
): Promise<z.output<S>> {
  // Only `application/json` (a CORS "simple request" cannot send it cross-site without a
  // preflight): `text/plain` or form bodies are 415 before anything is read.
  if (!isJsonContentType(c.req.header('content-type'))) throw new HTTPException(415);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    // The parser error is deliberately dropped (not even as `cause`): its text quotes the body.
    throw new RequestValidationError(INVALID_JSON_MESSAGE);
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new RequestValidationError(VALIDATION_MESSAGE, validationDetails(parsed.error));
  }
  return parsed.data;
}

function isJsonContentType(header: string | undefined): boolean {
  return header?.split(';', 1)[0]?.trim().toLowerCase() === 'application/json';
}

/** Bounded walk of an error's `cause` chain (the error itself first). */
export function causeChain(err: unknown, maxDepth = 8): unknown[] {
  const chain: unknown[] = [];
  let current = err;
  while (chain.length < maxDepth && current !== undefined && !chain.includes(current)) {
    chain.push(current);
    current = current instanceof Error ? current.cause : undefined;
  }
  return chain;
}

/**
 * What to log for an error. If a `SyntaxError` is anywhere in the cause chain, its text may
 * quote a request body (`Unexpected identifier "…"`), so only the error types are logged.
 */
export function loggableError(err: unknown): unknown {
  const chain = causeChain(err);
  if (!chain.some((e) => e instanceof SyntaxError)) return err;
  return { types: chain.map((e) => (e instanceof Error ? e.name : typeof e)) };
}

/** A client that went away mid-request (aborted upload): not a server error. */
export function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

export interface ClientError {
  code: ApiErrorCode;
  message: string;
}

const CLIENT_ERRORS: ReadonlyMap<number, ClientError> = new Map([
  [400, { code: 'VALIDATION_ERROR', message: VALIDATION_MESSAGE }],
  [401, { code: 'UNAUTHENTICATED', message: 'Bejelentkezés szükséges' }],
  [403, { code: 'FORBIDDEN', message: 'A művelet nem engedélyezett' }],
  [404, { code: 'NOT_FOUND', message: 'A kért erőforrás nem található' }],
  [413, { code: 'PAYLOAD_TOO_LARGE', message: 'A kérés törzse túl nagy' }],
  [415, { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'A kérés törzse csak JSON lehet' }],
  [429, { code: 'RATE_LIMITED', message: 'Túl sok kérés, próbáld újra később' }],
]);
const OTHER_CLIENT_ERROR: ClientError = { code: 'BAD_REQUEST', message: 'Hibás kérés' };

/** SPEC 6. code and fixed message for a 4xx status (never the exception's own text). */
export function clientErrorFor(status: number): ClientError {
  return CLIENT_ERRORS.get(status) ?? OTHER_CLIENT_ERROR;
}

/**
 * SPEC 6. error format for everything that reaches `onError`:
 * - {@link RequestValidationError}: 400 `VALIDATION_ERROR` (with `details` for schema issues);
 * - Hono `HTTPException` with a 4xx status (`csrf` 403, `bodyLimit` 413, …): that status with
 *   the code of {@link clientErrorFor}; its message and response are not used, nothing is logged
 *   (a client must not be able to fill the error log);
 * - an `AbortError` (the client went away): 500, logged at debug level with its type only;
 * - anything else, including an internal `ZodError` and a 5xx `HTTPException`: 500 `INTERNAL`,
 *   logged (see {@link loggableError}), with no stack trace, error text or details in the
 *   response.
 */
export function createErrorHandler(logger: Logger): ErrorHandler {
  return (err, c) => {
    if (err instanceof RequestValidationError) {
      return c.json(apiError('VALIDATION_ERROR', err.message, err.details), 400);
    }
    if (err instanceof HTTPException && err.status >= 400 && err.status < 500) {
      const { code, message } = clientErrorFor(err.status);
      return c.json(apiError(code, message), err.status);
    }
    // An aborted upload cannot be answered anyway; logging it as an error would let any
    // unauthenticated client fill the error log. Only the type, at debug level.
    if (isAbortError(err)) {
      logger.debug({ errType: err.name, method: c.req.method }, 'request aborted');
      return c.json(apiError('INTERNAL', INTERNAL_MESSAGE), 500);
    }
    // The URL goes in the `url` field (URL redaction); no headers.
    logger.error(
      { err: loggableError(err), method: c.req.method, url: c.req.url },
      'unhandled error',
    );
    return c.json(apiError('INTERNAL', INTERNAL_MESSAGE), 500);
  };
}
