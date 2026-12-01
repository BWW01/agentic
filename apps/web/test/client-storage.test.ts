import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Static checks of the T8 criteria that need a browser to observe: files are read as text.
const root = join(import.meta.dir, '..');
const sourceDirs = ['components', 'composables', 'layouts', 'middleware', 'pages', 'utils'];

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.(ts|vue)$/.test(name) ? [path] : [];
  });
}

const files = sourceDirs.flatMap((dir) => sources(join(root, dir)));

describe('no client-side storage or logging (the password must not leak)', () => {
  test('the scan sees the login page', () => {
    expect(files.some((file) => file.endsWith(join('pages', 'login.vue')))).toBe(true);
  });

  for (const file of files) {
    test(file.slice(root.length + 1), () => {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/\b(localStorage|sessionStorage|indexedDB|document\.cookie)\b/);
      expect(source).not.toMatch(/\bconsole\.\w+/);
    });
  }
});

describe('T8 wiring', () => {
  const read = (path: string) => readFileSync(join(root, path), 'utf8');

  test('HealthCard is on the overview and the settings page', () => {
    expect(read('pages/index.vue')).toContain('<HealthCard />');
    expect(read('pages/settings.vue')).toContain('<HealthCard />');
  });

  test('the auth middleware is global and the layout has a logout button', () => {
    expect(read('middleware/auth.global.ts')).toContain('defineNuxtRouteMiddleware');
    expect(read('layouts/default.vue')).toContain('Kijelentkezés');
  });
});
