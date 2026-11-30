import { expect, test } from 'bun:test';
// Imported through the workspace package name (not a relative path) to verify that
// `@agent-studio/shared` resolves both at runtime and for the type checker.
import { apiError, createLogger, errorResponseSchema } from '@agent-studio/shared';
import type { ErrorResponse } from '@agent-studio/shared';

test('@agent-studio/shared is importable by its package name', () => {
  const body: ErrorResponse = apiError('NOT_FOUND', 'Nincs ilyen erőforrás');
  expect(errorResponseSchema.parse(body)).toEqual(body);
  expect(typeof createLogger).toBe('function');
});
