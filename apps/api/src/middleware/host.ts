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
 * Literal loopback addresses, always allowed by the api even when `ALLOWED_HOSTS` does not list
 * them: DNS rebinding can only produce a `Host` the attacker's name resolves through, never an
 * IP literal, and a cross-site request to `127.0.0.1` is plain CSRF (Origin check). This keeps
 * the container healthcheck (`127.0.0.1:3001`) working with a VPN-only list. Caddy's list is
 * not widened by this.
 */
export const LOOPBACK_LITERALS: readonly string[] = ['127.0.0.1', '::1'];

/** The `host[:port]` of a URL, or `null` if it does not parse (e.g. a port above 65535). */
function urlHostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

/**
 * DNS rebinding guard (M0-T5 security finding 1): a request whose `Host` is not on the
 * allowlist (or a {@link LOOPBACK_LITERALS} address) is 403 `FORBIDDEN`, before the body limit,
 * CSRF, session and rate limit run. A rebound attacker page is same-origin with itself, so only
 * the host name tells it apart. The port is ignored, like in Caddy.
 *
 * Both the `Host` header and the host of the request URL must be allowed. Bun builds the URL
 * from the `Host` header (it ignores the authority of an absolute-form target), so the second
 * check matters for other adapters and synthetic requests. A URL that does not parse (Bun
 * builds one from `Host: localhost:99999`, or from an HTTP/1.0 request without `Host`) is
 * refused the same way: 403, not a 500 with an error log a client could flood.
 */
export function hostAllowlist(allowed: Iterable<string>): MiddlewareHandler {
  const hosts = new Set<string>(LOOPBACK_LITERALS);
  for (const entry of allowed) {
    const normalized = normalizeHostEntry(entry);
    if (normalized === null) throw new Error('invalid allowed host entry');
    hosts.add(normalized);
  }
  const isAllowed = (value: string | null): boolean => {
    const name = value === null ? null : hostnameOf(value);
    return name !== null && hosts.has(name);
  };
  return async (c, next) => {
    const header = c.req.header('host');
    if ((header !== undefined && !isAllowed(header)) || !isAllowed(urlHostOf(c.req.url))) {
      throw new HTTPException(403);
    }
    await next();
  };
}
