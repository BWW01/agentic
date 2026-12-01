export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 60_000;

export type AttemptResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/**
 * In-memory login throttling (single admin, single process): at most `maxFailures` failed
 * attempts in a sliding `windowMs`. Every attempt is counted as a failure up front, so
 * concurrent requests cannot all slip in before the first one fails; a success clears the
 * count. It is global, not per client: behind Caddy every client has the same address.
 */
export class LoginRateLimiter {
  private failures: number[] = [];

  constructor(
    private readonly maxFailures = LOGIN_MAX_FAILURES,
    private readonly windowMs = LOGIN_WINDOW_MS,
  ) {}

  /** Reserves an attempt at `now`, or says how long to wait (`Retry-After`, seconds). */
  tryAttempt(now: Date): AttemptResult {
    const t = now.getTime();
    this.failures = this.failures.filter((at) => at > t - this.windowMs);
    const oldest = this.failures[0];
    if (oldest !== undefined && this.failures.length >= this.maxFailures) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((oldest + this.windowMs - t) / 1000)),
      };
    }
    this.failures.push(t);
    return { allowed: true };
  }

  /** A successful login: the failures so far are forgotten. */
  succeeded(): void {
    this.failures = [];
  }
}
