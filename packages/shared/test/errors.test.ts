import { describe, expect, test } from 'bun:test';
import { apiError, errorResponseSchema } from '../src/errors.ts';

describe('errorResponseSchema', () => {
  test('accepts a minimal error', () => {
    const result = errorResponseSchema.safeParse({
      error: { code: 'NOT_FOUND', message: 'Nincs ilyen erőforrás' },
    });
    expect(result.success).toBe(true);
  });

  test('accepts an error with arbitrary details', () => {
    const body = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Érvénytelen bemenet',
        details: [{ path: ['password'], message: 'Required' }],
      },
    };
    expect(errorResponseSchema.parse(body)).toEqual(body);
  });

  test.each([
    ['missing error wrapper', { code: 'NOT_FOUND', message: 'x' }],
    ['missing code', { error: { message: 'x' } }],
    ['missing message', { error: { code: 'NOT_FOUND' } }],
    ['empty message', { error: { code: 'NOT_FOUND', message: '' } }],
    ['non-string code', { error: { code: 404, message: 'x' } }],
    ['lower-case code', { error: { code: 'not_found', message: 'x' } }],
    ['unknown inner field', { error: { code: 'NOT_FOUND', message: 'x', stack: 'at ...' } }],
    ['unknown outer field', { error: { code: 'NOT_FOUND', message: 'x' }, ok: false }],
    ['null', null],
    ['string', 'NOT_FOUND'],
  ])('rejects %s', (_label, input) => {
    expect(errorResponseSchema.safeParse(input).success).toBe(false);
  });
});

describe('apiError', () => {
  test('builds a body without details key when details is omitted', () => {
    const body = apiError('INTERNAL', 'Belső hiba');
    expect(body).toEqual({ error: { code: 'INTERNAL', message: 'Belső hiba' } });
    expect('details' in body.error).toBe(false);
    expect(JSON.stringify(body)).toBe('{"error":{"code":"INTERNAL","message":"Belső hiba"}}');
  });

  test('includes details when given, and the result satisfies the schema', () => {
    const body = apiError('VALIDATION_ERROR', 'Érvénytelen bemenet', { field: 'password' });
    expect(body.error.details).toEqual({ field: 'password' });
    expect(errorResponseSchema.safeParse(body).success).toBe(true);
  });

  test('keeps falsy but defined details', () => {
    expect(apiError('CONFLICT', 'Ütközés', null).error).toEqual({
      code: 'CONFLICT',
      message: 'Ütközés',
      details: null,
    });
  });
});
