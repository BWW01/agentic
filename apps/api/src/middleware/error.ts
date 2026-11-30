import type { ErrorHandler, MiddlewareHandler, NotFoundHandler } from 'hono';
import { z } from 'zod';
import { apiError } from '@agent-studio/shared';
import type { Logger } from '@agent-studio/shared';

export const INTERNAL_MESSAGE = 'Belső szerverhiba';
export const NOT_FOUND_MESSAGE = 'A kért útvonal nem található';
export const VALIDATION_MESSAGE = 'Érvénytelen bemenet';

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

/**
 * SPEC 6. error format for everything that reaches `onError`:
 * - Zod error: 400 `VALIDATION_ERROR` with the issues in `details`;
 * - anything else (including Hono's `HTTPException`): 500 `INTERNAL`, logged, with no stack
 *   trace or error text in the response.
 */
export function createErrorHandler(logger: Logger): ErrorHandler {
  return (err, c) => {
    if (err instanceof z.core.$ZodError) {
      return c.json(apiError('VALIDATION_ERROR', VALIDATION_MESSAGE, validationDetails(err)), 400);
    }
    // The URL goes in the `url` field (URL redaction); headers are not logged.
    logger.error({ err, method: c.req.method, url: c.req.url }, 'unhandled error');
    return c.json(apiError('INTERNAL', INTERNAL_MESSAGE), 500);
  };
}
