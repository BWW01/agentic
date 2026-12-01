import type { MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';

/** Default `ALLOWED_HOSTS`: loopback names only (SPEC 5.7). */
export const DEFAULT_ALLOWED_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '::1'];

/**
 * One allowlist entry: a host name or IPv4 address, or an IPv6 address (at least two colons, so
 * `name:port` is rejected). No port, no wildcard.
 */
export const HOST_ENTRY = /^(?:[a-z0-9.-]{1,253}|[0-9a-f.]*:[0-9a-f.]*:[0-9a-f:.]*)$/;

// `host[:port]` or `[ipv6][:port]` (RFC 9110 `Host`), nothing else (no userinfo, path or space).
const HOST_HEADER = /^(?:\[([0-9a-f:.]+)\]|([a-z0-9.-]+))(?::[0-9]{1,5})?$/i;

/**
 * Normalizes an allowlist entry the way Caddy's `host` matcher compares: lower case, IPv6
 * without brackets. Returns `null` for anything that is not a plain host name or address.
 */
export function normalizeHostEntry(entry: string): string | null {
  const value = entry
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, '$1');
  return HOST_ENTRY.test(value) ? value : null;
}

/** The host name of a `Host` header value (port and IPv6 brackets removed), or `null`. */
export function hostnameOf(hostHeader: string): string | null {
  const match = HOST_HEADER.exec(hostHeader);
  if (match === null) return null;
  return (match[1] ?? match[2] ?? '').toLowerCase() || null;
}

/**
 * DNS rebinding guard (M0-T5 security finding 1): a request whose `Host` is not on the
 * allowlist is 403 `FORBIDDEN`, before the body limit, CSRF, session and rate limit run.
 * A rebound attacker page is same-origin with itself, so only the host name tells it apart.
 * Both the `Host` header and the host of the parsed request URL must be allowed (they differ
 * for an absolute-form request target). The port is ignored, like in Caddy.
 */
export function hostAllowlist(allowed: Iterable<string>): MiddlewareHandler {
  const hosts = new Set<string>();
  for (const entry of allowed) {
    const normalized = normalizeHostEntry(entry);
    if (normalized === null) throw new Error('invalid allowed host entry');
    hosts.add(normalized);
  }
  const isAllowed = (value: string): boolean => {
    const name = hostnameOf(value);
    return name !== null && hosts.has(name);
  };
  return async (c, next) => {
    const header = c.req.header('host');
    if ((header !== undefined && !isAllowed(header)) || !isAllowed(new URL(c.req.url).host)) {
      throw new HTTPException(403);
    }
    await next();
  };
}
