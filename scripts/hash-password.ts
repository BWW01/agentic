/**
 * `bun run hash-password`: reads the admin password (hidden prompt, or stdin when piped) and
 * prints an `ADMIN_PASSWORD_HASH=...` line for `.env` (ADR 0007). The password is never printed.
 */
import { LOGIN_PASSWORD_MAX_LENGTH } from '../packages/shared/src/auth.ts';

const ARGON2_HASH = /^\$argon2(id|i|d)\$[A-Za-z0-9$=,+/]+$/;

/**
 * The `.env` line for a hash. Both loaders expand `$` in values: Bun even inside single quotes,
 * Docker Compose everywhere except inside single quotes. A double-quoted value with every `$`
 * escaped as `\$` is passed through unchanged by both (Bun: tested; Compose: checked manually,
 * re-checked in T9). The argon2 alphabet has no `"` or `\`, so nothing else needs escaping.
 */
export function formatEnvLine(hash: string): string {
  if (!ARGON2_HASH.test(hash)) throw new Error('unexpected hash format');
  return `ADMIN_PASSWORD_HASH="${hash.replaceAll('$', '\\$')}"`;
}

export function checkPassword(password: string): string | null {
  if (password.length === 0) return 'A jelszó nem lehet üres.';
  if (password.length > LOGIN_PASSWORD_MAX_LENGTH) {
    return `A jelszó legfeljebb ${LOGIN_PASSWORD_MAX_LENGTH} karakter lehet.`;
  }
  return null;
}

/**
 * Reads one line from the terminal without echoing it. A `data` listener, not `for await`:
 * leaving a `for await` loop early destroys stdin, so the second prompt failed with "The
 * operation was aborted" (found in the M0-T9 TTY check).
 */
async function promptHidden(label: string): Promise<string> {
  process.stderr.write(label);
  const stdin = process.stdin;
  const { promise, resolve } = Promise.withResolvers<string>();
  let value = '';
  const onData = (chunk: Buffer | string) => {
    for (const char of String(chunk)) {
      if (char === '\u0003') {
        stdin.setRawMode(false);
        process.stderr.write('\n');
        process.exit(130);
      }
      if (char === '\r' || char === '\n') return resolve(value);
      if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
      else value += char;
    }
  };
  const onEnd = () => resolve(value);
  stdin.setRawMode(true);
  stdin.on('data', onData);
  stdin.once('end', onEnd);
  stdin.resume();
  try {
    return await promise;
  } finally {
    stdin.off('data', onData);
    stdin.off('end', onEnd);
    stdin.setRawMode(false);
    stdin.pause();
    process.stderr.write('\n');
  }
}

async function readPassword(): Promise<string> {
  if (!process.stdin.isTTY) {
    // Piped: the whole input, without one trailing line break.
    return (await Bun.stdin.text()).replace(/\r?\n$/, '');
  }
  const first = await promptHidden('Jelszó: ');
  const second = await promptHidden('Jelszó újra: ');
  if (first !== second) throw new Error('A két jelszó nem egyezik.');
  return first;
}

async function main(): Promise<void> {
  const password = await readPassword();
  const problem = checkPassword(password);
  if (problem !== null) throw new Error(problem);
  const hash = await Bun.password.hash(password, 'argon2id');
  process.stdout.write(`${formatEnvLine(hash)}\n`);
}

if (import.meta.main) {
  main().catch((err: unknown) => {
    // Only our own fixed messages; nothing here contains the password.
    process.stderr.write(`${err instanceof Error ? err.message : 'hiba'}\n`);
    process.exit(1);
  });
}
