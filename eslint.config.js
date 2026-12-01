// @ts-check
import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import pluginVue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';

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
);
