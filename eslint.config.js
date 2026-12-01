// @ts-check
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import pluginVue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';

/**
 * TypeScript files linted with type information, and the tsconfig that covers each group.
 * `project` instead of `projectService`: the service would pick `apps/web/tsconfig.json` for
 * `apps/web/utils` and `apps/web/test`, which extends the generated `.nuxt/tsconfig.json` and
 * does not exist before `nuxi prepare`. The Nuxt-context web files (pages, components,
 * composables, middleware, `nuxt.config.ts`, `.vue`) are linted without type information for
 * the same reason; `vue-tsc` (`bun run typecheck`) still checks them.
 */
const TYPED_FILES = [
  'scripts/**/*.ts',
  'apps/api/{src,test}/**/*.ts',
  'apps/runner/{src,test}/**/*.ts',
  'apps/web/{utils,test}/**/*.ts',
  'packages/db/{src,test}/**/*.ts',
  'packages/db/drizzle.config.ts',
  'packages/shared/{src,test}/**/*.ts',
];
const TYPED_PROJECTS = [
  './tsconfig.json',
  './apps/api/tsconfig.json',
  './apps/runner/tsconfig.json',
  './apps/web/tsconfig.test.json',
  './packages/db/tsconfig.json',
  './packages/shared/tsconfig.json',
];

// Hono request body readers; in routes only `parseJsonBody` may read a body (415, size limit,
// no parser text in logs; M0-T5a security).
const BODY_READERS = 'json|text|arrayBuffer|blob|formData|parseBody';

export default defineConfig(
  globalIgnores([
    '**/node_modules/**',
    '**/dist/**',
    '**/coverage/**',
    '**/.nuxt/**',
    '**/.output/**',
    '**/migrations/**',
  ]),
  {
    files: ['**/*.{js,mjs,cjs,ts,mts,cts,vue}'],
    extends: [js.configs.recommended, tseslint.configs.recommended],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // Vue SFCs: vue-eslint-parser for the template, typescript-eslint for <script lang="ts">.
    // `essential` only (no formatting rules): Prettier owns the formatting of .vue files too.
    files: ['**/*.vue'],
    extends: [pluginVue.configs['flat/essential']],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    rules: {
      // Nuxt auto-imports (NuxtLink, useRoute, ...) are not visible to ESLint; vue-tsc checks them.
      'no-undef': 'off',
      // Nuxt names components by directory (components/ui/Button.vue -> UiButton),
      // and pages/layouts are routes, not components.
      'vue/multi-word-component-names': 'off',
      'vue/block-lang': ['error', { script: { lang: 'ts' } }],
      'vue/component-api-style': ['error', ['script-setup']],
      'vue/require-explicit-emits': 'error',
      'vue/no-unused-refs': 'error',
    },
  },
  {
    files: TYPED_FILES,
    languageOptions: {
      parserOptions: { project: TYPED_PROJECTS, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // An unhandled rejection kills the process (and with `restart: unless-stopped`, loops it).
      '@typescript-eslint/no-floating-promises': 'error',
    },
  },
  {
    files: ['apps/api/src/routes/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: `MemberExpression[object.property.name='req'][property.name=/^(${BODY_READERS}|raw)$/]`,
          message:
            'Read request bodies only with parseJsonBody (middleware/error.ts), never c.req.json() and the like.',
        },
      ],
    },
  },
);
