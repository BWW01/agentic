import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// `bun test` runs without Nuxt, so the helpers it covers may only import each other.
const utilsDir = join(import.meta.dir, '..', 'utils');
const importSource =
  /(?:^|\n)\s*(?:import|export)\b[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]/g;

describe('utils/ stays free of Nuxt and Vue', () => {
  for (const file of readdirSync(utilsDir).filter((name) => name.endsWith('.ts'))) {
    test(file, () => {
      const source = readFileSync(join(utilsDir, file), 'utf8');
      const imports = [...source.matchAll(importSource)].map((match) => match[1] ?? match[2]);
      for (const specifier of imports) expect(specifier).toStartWith('./');
    });
  }
});
