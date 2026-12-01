/** The outcome of a finished (or killed) command. */
export interface CommandResult {
  /** The exit code, or `null` if the process was killed by a signal. */
  exitCode: number | null;
  /** The complete standard output (empty after a timeout). stderr is never captured. */
  stdout: string;
  /** `true` if the process was killed because it ran longer than `timeoutMs`. */
  timedOut: boolean;
}

export interface CommandOptions {
  /** The complete environment of the child process (nothing is inherited implicitly). */
  env: Record<string, string>;
  /** The process is killed (SIGKILL) after this many milliseconds. */
  timeoutMs: number;
  /** Aborting kills the process (e.g. on runner shutdown). */
  signal?: AbortSignal;
}

/**
 * Starts a command from an argument array (never through a shell) and waits for it. Rejects if
 * the process cannot be started; a missing executable rejects with an error whose `code` is
 * `ENOENT`.
 */
export type CommandRunner = (
  argv: readonly [string, ...string[]],
  options: CommandOptions,
) => Promise<CommandResult>;

/** Larger output kills the process: `claude auth status` prints well under 1 KiB. */
export const MAX_COMMAND_OUTPUT_BYTES = 1024 * 1024;

const TIMED_OUT = Symbol('timed out');

/** The {@link CommandRunner} on `Bun.spawn`. */
export const runCommand: CommandRunner = async (argv, { env, timeoutMs, signal }) => {
  // Throws synchronously (code `ENOENT`) when the executable is not on the PATH of `env`.
  const proc = Bun.spawn([...argv], {
    env,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'ignore',
    killSignal: 'SIGKILL',
    maxBuffer: MAX_COMMAND_OUTPUT_BYTES,
    ...(signal === undefined ? {} : { signal }),
  });
  // Resolved by the timer: it also ends a stdout read that a grandchild keeps open after the
  // child itself has exited (M0-T6 security finding 3).
  const { promise: deadline, resolve: expire } = Promise.withResolvers<typeof TIMED_OUT>();
  const timer = setTimeout(() => {
    proc.kill('SIGKILL');
    expire(TIMED_OUT);
  }, timeoutMs);
  const stdout = new Response(proc.stdout).text();
  try {
    const exitCode = await Promise.race([proc.exited, deadline]);
    const output = exitCode === TIMED_OUT ? TIMED_OUT : await Promise.race([stdout, deadline]);
    if (exitCode === TIMED_OUT || output === TIMED_OUT) {
      // Do not wait for the rest of the output (a grandchild may still hold the pipe open).
      stdout.catch(() => {});
      return { exitCode: null, stdout: '', timedOut: true };
    }
    return {
      exitCode: proc.signalCode === null ? exitCode : null,
      stdout: output,
      timedOut: false,
    };
  } finally {
    clearTimeout(timer);
  }
};
