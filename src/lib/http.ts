/**
 * Every outbound HTTP call goes through safeFetch (docs/ENGINEERING.md "Security" and "Outside APIs"):
 * - SSRF: only https, only hosts on the allowlist, no IP literals, no credentials in the URL, and
 *   redirects are not followed (a redirect could point inside the network).
 * - A timeout on every call (AbortSignal.timeout).
 */

export const ALLOWED_HOSTS = new Set([
  "api.telegram.org",
  "graph.facebook.com",
  "open.tiktokapis.com",
  "api.open-meteo.com",
  "t.me",
]);

export class UnsafeUrlError extends Error {
  constructor(url: string, reason: string) {
    super(`Refused to fetch ${url.slice(0, 120)}: ${reason}`);
    this.name = "UnsafeUrlError";
  }
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

/** Throws unless the URL is safe to fetch from the server. */
export function assertSafeUrl(raw: string, allowHosts: Set<string> = ALLOWED_HOSTS): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError(raw, "not a URL");
  }
  if (url.protocol !== "https:") throw new UnsafeUrlError(raw, "only https is allowed");
  if (url.username || url.password) throw new UnsafeUrlError(raw, "credentials in the URL");
  const host = url.hostname.toLowerCase();
  if (IPV4.test(host) || host.startsWith("[") || host.includes(":")) throw new UnsafeUrlError(raw, "IP addresses are not allowed");
  if (url.port && url.port !== "443") throw new UnsafeUrlError(raw, "non-standard port");
  if (!allowHosts.has(host)) throw new UnsafeUrlError(raw, `host ${host} is not on the allowlist`);
  return url;
}

export type SafeFetchInit = RequestInit & { timeoutMs?: number; allowHosts?: Set<string> };

export async function safeFetch(raw: string, init: SafeFetchInit = {}): Promise<Response> {
  const { timeoutMs = 15_000, allowHosts, ...rest } = init;
  const url = assertSafeUrl(raw, allowHosts);
  return fetch(url, { ...rest, redirect: "manual", signal: rest.signal ?? AbortSignal.timeout(timeoutMs) });
}
