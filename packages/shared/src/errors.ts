import { z } from 'zod';

/**
 * Machine-readable error code, e.g. `NOT_FOUND`, `VALIDATION_ERROR` (UPPER_SNAKE_CASE).
 */
/**
 * Every error code the API returns (ADR 0009), with its HTTP status:
 * 400 `VALIDATION_ERROR`, 401 `UNAUTHENTICATED` / `INVALID_CREDENTIALS`, 403 `FORBIDDEN`,
 * 404 `NOT_FOUND`, 413 `PAYLOAD_TOO_LARGE`, 415 `UNSUPPORTED_MEDIA_TYPE`, 429 `RATE_LIMITED`,
 * any other 4xx `BAD_REQUEST`, 500 `INTERNAL`.
 */
export const API_ERROR_CODES = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'INVALID_CREDENTIALS',
  'FORBIDDEN',
  'NOT_FOUND',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'RATE_LIMITED',
  'BAD_REQUEST',
  'INTERNAL',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const errorCodeSchema = z.string().regex(/^[A-Z][A-Z0-9_]*$/, 'UPPER_SNAKE_CASE expected');

/**
 * The single error response format of the API (SPEC 6.):
 * `{ error: { code, message, details? } }`.
 */
export const errorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: errorCodeSchema,
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

/**
 * Builds an error response body. The `details` key is omitted when not given,
 * so the serialized JSON never contains `"details": undefined`. Only the documented
 * {@link ApiErrorCode}s compile.
 */
export function apiError(code: ApiErrorCode, message: string, details?: unknown): ErrorResponse {
  return {
    error: details === undefined ? { code, message } : { code, message, details },
  };
}
