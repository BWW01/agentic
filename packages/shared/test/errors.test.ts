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
    expect(apiError('BAD_REQUEST', 'Hibás kérés', null).error).toEqual({
      code: 'BAD_REQUEST',
      message: 'Hibás kérés',
      details: null,
    });
  });
});

describe('error schema edge cases', () => {
  test.each([
    ['digit-leading code', 'NOT_FOUND'.replace('N', '1')],
    ['code with space', 'NOT FOUND'],
    ['code with dash', 'NOT-FOUND'],
    ['accented code', 'ÉRVÉNYTELEN'],
    ['empty code', ''],
    ['trailing newline in code', 'NOT_FOUND\n'],
  ])('rejects %s', (_l, code) => {
    expect(errorResponseSchema.safeParse({ error: { code, message: 'x' } }).success).toBe(false);
  });

  test.each(['A', 'A1', 'NOT_FOUND', 'E_2_X'])('accepts code %s', (code) => {
    expect(errorResponseSchema.safeParse({ error: { code, message: 'x' } }).success).toBe(true);
  });

  test('accepts accented and very long messages, and whitespace-only message', () => {
    for (const message of ['Érvénytelen bemenet: árvíztűrő', 'ű'.repeat(100_000), ' ']) {
      expect(errorResponseSchema.safeParse({ error: { code: 'X', message } }).success).toBe(true);
    }
  });

  test('rejects array error wrapper, null error, undefined and non-string message', () => {
    for (const input of [
      { error: [] },
      { error: null },
      undefined,
      { error: { code: 'X', message: 42 } },
      { error: { code: 'X', message: null } },
      { error: { code: null, message: 'x' } },
    ]) {
      expect(errorResponseSchema.safeParse(input).success).toBe(false);
    }
  });

  test('details may be null, an empty array or a nested object', () => {
    for (const details of [null, [], {}, { a: { b: [1] } }, 0, '']) {
      const body = { error: { code: 'X', message: 'm', details } };
      expect(errorResponseSchema.parse(body)).toEqual(body);
    }
  });

  test('apiError: explicit null details are kept, JSON round trip has no details key otherwise', () => {
    expect(apiError('INTERNAL', 'm', null).error).toHaveProperty('details', null);
    expect(JSON.stringify(apiError('INTERNAL', 'm'))).toBe(
      '{"error":{"code":"INTERNAL","message":"m"}}',
    );
    expect(JSON.stringify(apiError('INTERNAL', 'm', undefined))).not.toContain('details');
  });

  test('apiError does not validate: an invalid code is rejected by the schema, not the helper', () => {
    // @ts-expect-error -- only ApiErrorCode values compile; this checks the runtime path anyway
    expect(errorResponseSchema.safeParse(apiError('bad code', 'm')).success).toBe(false);
    expect(errorResponseSchema.safeParse(apiError('INTERNAL', '')).success).toBe(false);
  });
});
