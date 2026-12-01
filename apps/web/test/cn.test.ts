import { describe, expect, test } from 'bun:test';
import { cn } from '../utils/cn';

describe('cn', () => {
  test('joins strings and skips falsy values', () => {
    expect(cn('a', false, null, undefined, '', 'b')).toBe('a b');
  });

  test('flattens nested arrays', () => {
    expect(cn(['a', ['b', false, ['c']]], 'd')).toBe('a b c d');
  });

  test('keeps object keys with truthy values only', () => {
    expect(cn({ a: true, b: false, c: 1, d: 0, e: null, f: 'x' })).toBe('a c f');
  });

  test('normalises whitespace and removes duplicates, first occurrence wins', () => {
    expect(cn('  a   b\n', 'b  c', ['a'], { c: true, d: true })).toBe('a b c d');
  });

  test('returns an empty string for no input', () => {
    expect(cn()).toBe('');
    expect(cn(false, [], {})).toBe('');
  });
});
