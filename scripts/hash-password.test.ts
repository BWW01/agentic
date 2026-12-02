import { describe, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPassword, formatEnvLine } from './hash-password.ts';

// Obviously fake value only.
const FAKE_PW = 'fake-admin-pw-$HOME-t5';
const SCRIPT = fileURLToPath(new URL('./hash-password.ts', import.meta.url));

/** What Bun's `.env` loader makes of `line`: the value of ADMIN_PASSWORD_HASH in a child. */
async function loadWithBun(line: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'hash-password-'));
  try {
    const file = join(dir, 'test.env');
    await writeFile(file, `OTHER=1\n${line}\n`);
    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        `--env-file=${file}`,
        '-e',
        'process.stdout.write(process.env.ADMIN_PASSWORD_HASH ?? "")',
      ],
      { env: { PATH: process.env.PATH ?? '' }, stdout: 'pipe' },
    );
    expect(await child.exited).toBe(0);
    return await new Response(child.stdout).text();
  } finally {
    await rm(dir, { recursive: true });
  }
}

describe('hash-password', () => {
  test('formatEnvLine escapes every $ inside double quotes', () => {
    expect(formatEnvLine('$argon2id$v=19$m=8,t=1,p=1$c2FsdA$aGFzaA')).toBe(
      'ADMIN_PASSWORD_HASH="\\$argon2id\\$v=19\\$m=8,t=1,p=1\\$c2FsdA\\$aGFzaA"',
    );
    expect(() => formatEnvLine('$2b$10$abc')).toThrow('unexpected hash format');
    expect(() => formatEnvLine('$argon2id$x"y')).toThrow();
  });

  test('checkPassword: non-empty, at most 1024 characters', () => {
    expect(checkPassword('')).not.toBeNull();
    expect(checkPassword('a'.repeat(1025))).not.toBeNull();
    expect(checkPassword('a'.repeat(1024))).toBeNull();
  });

  test('piped password: the printed line round-trips through the Bun .env loader', async () => {
    const child = Bun.spawn([process.execPath, '--no-env-file', SCRIPT], {
      env: { PATH: process.env.PATH ?? '', HOME: '/fake-home' },
      stdin: new TextEncoder().encode(`${FAKE_PW}\n`),
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(await child.exited).toBe(0);
    const stdout = await new Response(child.stdout).text();
    const stderr = await new Response(child.stderr).text();
    expect(stdout + stderr).not.toContain(FAKE_PW);
    expect(stdout).toMatch(/^ADMIN_PASSWORD_HASH="\\\$argon2id\\\$[^"\n]+"\n$/);

    const loaded = await loadWithBun(stdout.trim());
    expect(loaded).toStartWith('$argon2id$');
    expect(formatEnvLine(loaded)).toBe(stdout.trim());
    expect(await Bun.password.verify(FAKE_PW, loaded)).toBe(true);
  }, 20_000);

  test('an unescaped hash would be mangled by the loader (why escaping is needed)', async () => {
    const hash = await Bun.password.hash(FAKE_PW, { algorithm: 'argon2id', memoryCost: 8 });
    expect(await loadWithBun(`ADMIN_PASSWORD_HASH='${hash}'`)).not.toBe(hash);
  });

  test('an empty piped password exits with 1 and prints no hash', async () => {
    const child = Bun.spawn([process.execPath, '--no-env-file', SCRIPT], {
      env: { PATH: process.env.PATH ?? '' },
      stdin: new TextEncoder().encode('\n'),
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(await child.exited).toBe(1);
    expect(await new Response(child.stdout).text()).toBe('');
  });

  // A real terminal (util-linux `script` allocates a pty): the recommended, hidden prompt.
  test.skipIf(Bun.which('script') === null)(
    'TTY prompt: asks twice without echo and prints a verifiable hash',
    async () => {
      const command = `${process.execPath} --no-env-file ${SCRIPT}`;
      const child = Bun.spawn(['script', '-qec', command, '/dev/null'], {
        env: { PATH: process.env.PATH ?? '', HOME: '/fake-home' },
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'pipe',
      });
      // Once for each prompt (`Jelszó: `, `Jelszó újra: `).
      for (let i = 0; i < 2; i += 1) {
        await Bun.sleep(1000);
        await child.stdin.write(`${FAKE_PW}\r`);
        await child.stdin.flush();
      }
      await Bun.sleep(1500);
      await child.stdin.end();
      expect(await child.exited).toBe(0);
      const output = await new Response(child.stdout).text();
      expect(output).toContain('Jelszó újra: ');
      expect(output).not.toContain(FAKE_PW);
      const line = /ADMIN_PASSWORD_HASH="[^"\r\n]+"/.exec(output)?.[0] ?? '';
      const loaded = await loadWithBun(line);
      expect(await Bun.password.verify(FAKE_PW, loaded)).toBe(true);
    },
    20_000,
  );
});
