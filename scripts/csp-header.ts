import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Builds the Content-Security-Policy for the generated SPA (M0-T8 security L3). `nuxi generate`
 * writes one executable inline script into every page (`window.__NUXT__` config with a random
 * build id), so instead of `'unsafe-inline'` the policy allows exactly those scripts by hash.
 * Run at image build time: `bun scripts/csp-header.ts <public dir>` prints a Caddyfile line.
 */

const SCRIPT_TAG = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const EXECUTABLE_TYPES = new Set(['', 'module', 'text/javascript', 'application/javascript']);

/** `true` if the browser executes a `<script>` with these attributes (data blocks are not). */
function isExecutableInline(attributes: string): boolean {
  if (/\bsrc\s*=/i.test(attributes)) return false;
  const type = /\btype\s*=\s*["']?([^"'\s>]*)/i.exec(attributes)?.[1] ?? '';
  return EXECUTABLE_TYPES.has(type.toLowerCase());
}

/** CSP source expressions (`'sha256-…'`) for every executable inline script in `html`. */
export function inlineScriptHashes(html: string): string[] {
  const hashes: string[] = [];
  for (const [, attributes = '', body = ''] of html.matchAll(SCRIPT_TAG)) {
    if (!isExecutableInline(attributes)) continue;
    hashes.push(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
  }
  return hashes;
}

/** The policy: same-origin only, no framing, no plugins, inline scripts only by hash. */
export function buildCsp(scriptHashes: Iterable<string>): string {
  const scripts = [...new Set(scriptHashes)].sort();
  return [
    "default-src 'self'",
    ["script-src 'self'", ...scripts].join(' '),
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

/** Every `.html` file below `dir`. */
async function htmlFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.html'))
    .map((entry) => join(entry.parentPath, entry.name));
}

/** The Caddyfile `header` line for the pages in `publicDir`. */
export async function cspHeaderLine(publicDir: string): Promise<string> {
  const files = await htmlFiles(publicDir);
  if (files.length === 0) throw new Error('no .html files found');
  const hashes = (await Promise.all(files.map((file) => readFile(file, 'utf8')))).flatMap(
    inlineScriptHashes,
  );
  return `header Content-Security-Policy "${buildCsp(hashes)}"\n`;
}

if (import.meta.main) {
  const dir = process.argv[2];
  if (dir === undefined) {
    process.stderr.write('usage: bun scripts/csp-header.ts <public dir>\n');
    process.exit(1);
  }
  process.stdout.write(await cspHeaderLine(dir));
}
