import { describe, expect, test } from 'bun:test';
import { nextTabIndex, resolveActiveTabId, type TabItem } from '../utils/tabs';

const tabs: TabItem[] = [
  { id: 'a', label: 'A' },
  { id: 'b', label: 'B', disabled: true },
  { id: 'c', label: 'C' },
  { id: 'd', label: 'D' },
];

describe('nextTabIndex', () => {
  test('ArrowRight moves to the next enabled tab, skipping disabled ones', () => {
    expect(nextTabIndex(tabs, 0, 'ArrowRight')).toBe(2);
    expect(nextTabIndex(tabs, 2, 'ArrowRight')).toBe(3);
  });

  test('ArrowRight wraps around from the last tab', () => {
    expect(nextTabIndex(tabs, 3, 'ArrowRight')).toBe(0);
  });

  test('ArrowLeft moves back, skipping disabled ones, and wraps around', () => {
    expect(nextTabIndex(tabs, 2, 'ArrowLeft')).toBe(0);
    expect(nextTabIndex(tabs, 0, 'ArrowLeft')).toBe(3);
  });

  test('Home and End jump to the first and last enabled tab', () => {
    const edges: TabItem[] = [
      { id: 'x', label: 'X', disabled: true },
      { id: 'y', label: 'Y' },
      { id: 'z', label: 'Z' },
      { id: 'w', label: 'W', disabled: true },
    ];
    expect(nextTabIndex(edges, 2, 'Home')).toBe(1);
    expect(nextTabIndex(edges, 1, 'End')).toBe(2);
  });

  test('ignores keys that are not navigation keys', () => {
    for (const key of ['Enter', ' ', 'Tab', 'ArrowUp', 'ArrowDown', 'a']) {
      expect(nextTabIndex(tabs, 0, key)).toBeNull();
    }
  });

  test('stays on the only enabled tab', () => {
    const single: TabItem[] = [
      { id: 'a', label: 'A', disabled: true },
      { id: 'b', label: 'B' },
    ];
    expect(nextTabIndex(single, 1, 'ArrowRight')).toBe(1);
    expect(nextTabIndex(single, 1, 'ArrowLeft')).toBe(1);
  });

  test('returns null when there is no enabled tab', () => {
    expect(nextTabIndex([], 0, 'ArrowRight')).toBeNull();
    expect(nextTabIndex([{ disabled: true }], 0, 'Home')).toBeNull();
  });
});

describe('resolveActiveTabId', () => {
  test('keeps a known, enabled id', () => {
    expect(resolveActiveTabId(tabs, 'c')).toBe('c');
  });

  test('falls back to the first enabled tab for a missing, unknown or disabled id', () => {
    expect(resolveActiveTabId(tabs, undefined)).toBe('a');
    expect(resolveActiveTabId(tabs, 'nope')).toBe('a');
    expect(resolveActiveTabId(tabs, 'b')).toBe('a');
  });

  test('returns null when no tab can be selected', () => {
    expect(resolveActiveTabId([], 'a')).toBeNull();
    expect(resolveActiveTabId([{ id: 'a', label: 'A', disabled: true }], 'a')).toBeNull();
  });
});
