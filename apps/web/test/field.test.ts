import { describe, expect, test } from 'bun:test';
import { fieldMessage } from '../utils/field';

describe('fieldMessage', () => {
  test('returns null without error or hint', () => {
    expect(fieldMessage('pw', {})).toBeNull();
    expect(fieldMessage('pw', { error: null, hint: '' })).toBeNull();
  });

  test('describes the control with the hint', () => {
    expect(fieldMessage('pw', { hint: 'Legalább 8 karakter' })).toEqual({
      id: 'pw-hint',
      text: 'Legalább 8 karakter',
      isError: false,
    });
  });

  test('the error replaces the hint', () => {
    expect(fieldMessage('pw', { error: 'Hibás jelszó', hint: 'Legalább 8 karakter' })).toEqual({
      id: 'pw-error',
      text: 'Hibás jelszó',
      isError: true,
    });
  });
});
