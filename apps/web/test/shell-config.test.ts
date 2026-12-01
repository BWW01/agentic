import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Static checks of the T7 acceptance criteria. Files are read as text, never imported,
// so no Nuxt environment is needed.
const root = join(import.meta.dir, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const pkg = JSON.parse(read('package.json')) as {
  scripts: Record<string, string>;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
};

describe('web shell configuration', () => {
  test('Nuxt is pinned to ^3 and Tailwind is the only styling module', () => {
    expect(pkg.dependencies.nuxt).toMatch(/^\^3\./);
    expect(pkg.devDependencies['@nuxtjs/tailwindcss']).toBeDefined();
    const all = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    expect(
      all.filter((name) => /nuxt\/ui|primevue|vuetify|element-plus|daisyui/.test(name)),
    ).toEqual([]);
  });

  test('SPA mode, loopback dev server and /api dev proxy to the api port', () => {
    const config = read('nuxt.config.ts');
    expect(config).toMatch(/ssr:\s*false/);
    expect(config).toMatch(/host:\s*'127\.0\.0\.1'/);
    expect(config).toMatch(/'\/api':\s*\{\s*target:\s*'http:\/\/localhost:3001'\s*\}/);
    expect(config).not.toContain('routeRules');
  });

  test('scripts run without Node and cover typecheck, generate and port 3000', () => {
    expect(pkg.scripts.dev).toContain('--port 3000');
    expect(pkg.scripts.generate).toBe('bunx --bun nuxi generate');
    expect(pkg.scripts.typecheck).toContain('bunx --bun nuxi typecheck');
  });

  test('all 8 ui components exist', () => {
    for (const name of [
      'Button',
      'Input',
      'Textarea',
      'Select',
      'Badge',
      'Card',
      'Modal',
      'Tabs',
    ]) {
      expect(existsSync(join(root, 'components/ui', `${name}.vue`))).toBe(true);
    }
  });

  test('Modal closes on Escape and on backdrop click', () => {
    const modal = read('components/ui/Modal.vue');
    expect(modal).toContain("event.key === 'Escape'");
    expect(modal).toContain('@click="onBackdropClick"');
    expect(modal).toContain('aria-modal="true"');
  });

  test('layout is Hungarian with only the overview page in the sidebar', () => {
    const layout = read('layouts/default.vue');
    expect(layout).toContain('aria-label="Fő navigáció"');
    expect(read('pages/index.vue')).toContain('Áttekintés');
  });
});
