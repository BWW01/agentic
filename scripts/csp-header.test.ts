import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildCsp, cspHeaderLine, inlineScriptHashes } from './csp-header.ts';

const sha = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

// Shaped like the `nuxi generate` output (SPA mode).
const CONFIG = 'window.__NUXT__={};window.__NUXT__.config={public:{},app:{buildId:"x"}}';
const PAGE = `<!DOCTYPE html><html><head>
<script type="module" src="/_nuxt/entry.js" crossorigin></script>
<script id="unhead:payload" type="application/json">{"title":"AgentStudio"}</script></head>
<body><div id="__nuxt"></div><script>${CONFIG}</script>
<script type="application/json" id="__NUXT_DATA__">[{"a":1}]</script></body></html>`;

describe('inlineScriptHashes', () => {
  test('hashes only executable inline scripts (not src scripts or JSON data blocks)', () => {
    expect(inlineScriptHashes(PAGE)).toEqual([sha(CONFIG)]);
  });

  test.each([
    ['<script type="module">a()</script>', 'a()'],
    ["<SCRIPT TYPE='text/javascript'>b()</SCRIPT >", 'b()'],
    ['<script nonce="x">\nc()\n</script>', '\nc()\n'],
  ])('executable: %p', (html, body) => {
    expect(inlineScriptHashes(html)).toEqual([sha(body)]);
  });

  test.each([
    '<script src="/a.js"></script>',
    '<script type="application/ld+json">{}</script>',
    '<script type="importmap">{}</script>',
    '<div>no script</div>',
  ])('ignored: %p', (html) => {
    expect(inlineScriptHashes(html)).toEqual([]);
  });
});

describe('buildCsp', () => {
  test('same-origin policy without unsafe-inline, framing or plugins', () => {
    const csp = buildCsp(["'sha256-b'", "'sha256-a'", "'sha256-b'"]);
    expect(csp).toContain("script-src 'self' 'sha256-a' 'sha256-b';");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).not.toContain('unsafe');
  });
});

describe('cspHeaderLine', () => {
  test('collects the hashes of every page below the directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'csp-header-'));
    try {
      await mkdir(join(dir, 'login'));
      await writeFile(join(dir, 'index.html'), PAGE);
      await writeFile(join(dir, 'login', 'index.html'), '<script>other()</script>');
      await writeFile(join(dir, 'app.js'), '<script>ignored()</script>');
      const line = await cspHeaderLine(dir);
      expect(line).toStartWith("header Content-Security-Policy \"default-src 'self';");
      expect(line).toContain(sha(CONFIG));
      expect(line).toContain(sha('other()'));
      expect(line).not.toContain(sha('ignored()'));
      expect(line.endsWith('"\n')).toBe(true);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('an empty directory is an error (a broken build must not ship a policy)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'csp-header-'));
    try {
      await expect(cspHeaderLine(dir)).rejects.toThrow('no .html files found');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
