import { describe, expect, test } from 'bun:test';
import {
  badgeClasses,
  badgeTones,
  buttonClasses,
  buttonSizes,
  buttonVariants,
  fieldClasses,
} from '../utils/variants';

const tokens = (classes: string) => classes.split(' ');

describe('buttonClasses', () => {
  test('defaults to the primary, medium, inline button', () => {
    expect(buttonClasses()).toBe(buttonClasses({ variant: 'primary', size: 'md', block: false }));
    expect(tokens(buttonClasses())).toContain('bg-indigo-600');
    expect(tokens(buttonClasses())).toContain('h-10');
    expect(tokens(buttonClasses())).not.toContain('w-full');
  });

  test('every variant and size gives a distinct class list', () => {
    const variants = new Set(buttonVariants.map((variant) => buttonClasses({ variant })));
    const sizes = new Set(buttonSizes.map((size) => buttonClasses({ size })));
    expect(variants.size).toBe(buttonVariants.length);
    expect(sizes.size).toBe(buttonSizes.length);
  });

  test('maps variants and sizes to their colours and dimensions', () => {
    expect(tokens(buttonClasses({ variant: 'danger' }))).toContain('bg-red-600');
    expect(tokens(buttonClasses({ variant: 'secondary' }))).toContain('border-slate-300');
    expect(tokens(buttonClasses({ variant: 'ghost' }))).toContain('hover:bg-slate-100');
    expect(tokens(buttonClasses({ size: 'sm' }))).toContain('h-8');
  });

  test('block buttons take the full width', () => {
    expect(tokens(buttonClasses({ block: true }))).toContain('w-full');
  });

  test('always carries the focus ring and the disabled styles', () => {
    for (const variant of buttonVariants) {
      const classes = tokens(buttonClasses({ variant }));
      expect(classes).toContain('focus-visible:ring-2');
      expect(classes).toContain('disabled:opacity-50');
    }
  });
});

describe('badgeClasses', () => {
  test('defaults to neutral', () => {
    expect(badgeClasses()).toBe(badgeClasses('neutral'));
    expect(tokens(badgeClasses())).toContain('bg-slate-100');
  });

  test('maps every tone to its own colour', () => {
    expect(new Set(badgeTones.map((tone) => badgeClasses(tone))).size).toBe(badgeTones.length);
    expect(tokens(badgeClasses('success'))).toContain('bg-green-50');
    expect(tokens(badgeClasses('warning'))).toContain('bg-amber-50');
    expect(tokens(badgeClasses('danger'))).toContain('bg-red-50');
    expect(tokens(badgeClasses('info'))).toContain('bg-sky-50');
  });
});

describe('fieldClasses', () => {
  test('uses the neutral border by default and the red one when invalid', () => {
    expect(tokens(fieldClasses())).toContain('border-slate-300');
    expect(tokens(fieldClasses())).not.toContain('border-red-500');
    expect(tokens(fieldClasses(true))).toContain('border-red-500');
    expect(tokens(fieldClasses(true))).not.toContain('border-slate-300');
  });
});
