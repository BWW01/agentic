// Pure helpers only: this directory is unit-tested with `bun test`, so no Nuxt or Vue imports.

export interface PollerTimers {
  setInterval(callback: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

export interface Poller {
  /** Runs the task now, then every `intervalMs`. Calling it again while running is a no-op. */
  start(): void;
  stop(): void;
}

const defaultTimers: PollerTimers = {
  setInterval: (callback, ms) => globalThis.setInterval(callback, ms),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
};

/**
 * Periodic refresh (HealthCard: every 10 s). A tick is skipped while the previous run is still
 * pending, so slow responses never pile up. The task must handle its own errors.
 */
export function createPoller(
  task: () => Promise<void>,
  intervalMs: number,
  timers: PollerTimers = defaultTimers,
): Poller {
  let handle: unknown = null;
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    void task()
      .catch(() => undefined)
      .finally(() => {
        running = false;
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
    },
  };
}
