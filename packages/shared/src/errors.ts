import { z } from 'zod';

/**
 * Machine-readable error code, e.g. `NOT_FOUND`, `VALIDATION_ERROR` (UPPER_SNAKE_CASE).
 */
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
 * so the serialized JSON never contains `"details": undefined`.
 */
export function apiError(code: string, message: string, details?: unknown): ErrorResponse {
  return {
    error: details === undefined ? { code, message } : { code, message, details },
  };
}
