import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { isNavItemActive, navItems } from '../utils/navigation';

const pagesDir = join(import.meta.dir, '..', 'pages');

/** `/` -> pages/index.vue, `/foo` -> pages/foo.vue or pages/foo/index.vue. */
function pageExists(path: string): boolean {
  const rel = path.replace(/^\/|\/$/g, '');
  if (rel === '') return existsSync(join(pagesDir, 'index.vue'));
  return existsSync(join(pagesDir, `${rel}.vue`)) || existsSync(join(pagesDir, rel, 'index.vue'));
}

describe('navItems', () => {
  test('lists the overview and the settings page, in Hungarian', () => {
    expect(navItems).toEqual([
      { to: '/', label: 'Áttekintés' },
      { to: '/settings', label: 'Beállítások' },
    ]);
  });

  test('every entry points to an existing page', () => {
    for (const item of navItems) expect(pageExists(item.to)).toBe(true);
  });
});

describe('isNavItemActive', () => {
  test('the root entry only matches the root path', () => {
    expect(isNavItemActive('/', '/')).toBe(true);
    expect(isNavItemActive('/', '/settings')).toBe(false);
  });

  test('other entries match themselves and their sub-paths', () => {
    expect(isNavItemActive('/projects', '/projects')).toBe(true);
    expect(isNavItemActive('/projects', '/projects/42')).toBe(true);
    expect(isNavItemActive('/projects', '/projects-old')).toBe(false);
    expect(isNavItemActive('/projects', '/')).toBe(false);
  });
});
