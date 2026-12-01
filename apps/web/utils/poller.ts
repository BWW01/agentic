// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.

export interface PollerTimers {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface PollerOptions {
  /** Aborts a run's signal after this many ms (default: no timeout). */
  timeoutMs?: number;
  timers?: PollerTimers;
}

export interface Poller {
  /** Runs the task now, then every `intervalMs`. Calling it again while running is a no-op. */
  start(): void;
  /** Stops the ticks and aborts the run in flight. */
  stop(): void;
}

const defaultTimers: PollerTimers = {
  setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/**
 * Periodic refresh (HealthCard: every 5 s). A tick is skipped while the previous run is still
 * pending, so slow responses never pile up. Each run gets an `AbortSignal` that fires after
 * `timeoutMs` (a hanging request must not freeze the last good state on screen) and on
 * `stop()`. The task must handle its own errors.
 */
export function createPoller(
  task: (signal: AbortSignal) => Promise<void>,
  intervalMs: number,
  { timeoutMs, timers = defaultTimers }: PollerOptions = {},
): Poller {
  let handle: unknown = null;
  let current: AbortController | null = null;
  const tick = () => {
    if (current !== null) return;
    const controller = new AbortController();
    current = controller;
    const timeout =
      timeoutMs === undefined
        ? null
        : timers.setTimeout(() => controller.abort(new Error('poll timeout')), timeoutMs);
    void task(controller.signal)
      .catch(() => undefined)
      .finally(() => {
        if (timeout !== null) timers.clearTimeout(timeout);
        if (current === controller) current = null;
      });
  };
  return {
    start() {
      if (handle !== null) return;
      handle = timers.setInterval(tick, intervalMs);
      tick();
    },
    stop() {
      if (handle === null) return;
      timers.clearInterval(handle);
      handle = null;
      current?.abort(new Error('poller stopped'));
      current = null;
    },
  };
}
