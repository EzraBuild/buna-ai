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

// --- Retries ------------------------------------------------------------------

/** Statuses worth another try: the request wasn't processed, or the server is briefly unwell. */
export const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

/** Retry-After as milliseconds: seconds ("30") or an HTTP date. Null when absent or unreadable. */
export function retryAfterMs(value: string | number | null | undefined, now: number = Date.now()): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (Number.isFinite(n)) return n >= 0 ? Math.round(n * 1000) : null;
  const at = Date.parse(String(value));
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/** What a classifier says about a failure. `afterMs` is the server's Retry-After, when it gave one. */
export type Verdict = { retry: boolean; afterMs?: number | null };

export type RetryPolicy = {
  /** Total tries, including the first. */
  attempts: number;
  baseMs: number;
  maxMs: number;
  /** Longer waits aren't spent in this request: the job is deferred instead (no attempt used). */
  maxInlineWaitMs: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

export const DEFAULT_RETRY: RetryPolicy = { attempts: 3, baseMs: 500, maxMs: 8_000, maxInlineWaitMs: 10_000 };

/** A rate limit or outage longer than we wait inline: the job waits for the given time. */
export class RetryLaterError extends Error {
  constructor(
    message: string,
    public readonly delayMs: number,
  ) {
    super(message);
    this.name = "RetryLaterError";
  }
}

/**
 * Run `fn`, retrying only failures the classifier calls retryable, with full-jitter exponential
 * backoff (or exactly the server's Retry-After). Non-retryable errors are thrown at once.
 */
export async function withRetry<T>(fn: (attempt: number) => Promise<T>, classify: (e: unknown) => Verdict, policy: RetryPolicy = DEFAULT_RETRY): Promise<T> {
  const sleep = policy.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = policy.random ?? Math.random;
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt);
    } catch (e) {
      const v = classify(e);
      if (!v.retry) throw e;
      const backoff = Math.floor(random() * Math.min(policy.maxMs, policy.baseMs * 2 ** (attempt - 1)));
      const wait = v.afterMs ?? backoff;
      if (attempt >= policy.attempts || wait > policy.maxInlineWaitMs) {
        const message = e instanceof Error ? e.message : String(e);
        throw new RetryLaterError(`${message} (will try again in ${Math.ceil(Math.max(wait, 30_000) / 1000)} s)`, Math.max(wait, 30_000));
      }
      await sleep(wait);
    }
  }
}

/** Timeouts and dropped connections: the request may or may not have been processed. */
export function isNetworkOrTimeout(e: unknown): boolean {
  const name = e instanceof Error ? e.name : "";
  return name === "TimeoutError" || name === "AbortError" || (e instanceof TypeError && /fetch failed|network|socket|ECONN/i.test(String(e.message) + String((e as { cause?: unknown }).cause ?? "")));
}

/**
 * The standard classifier. An idempotent call (a read, an edit) retries on retryable statuses
 * and on timeouts. A call that creates something (a send, a publish) retries only on 429, which
 * means it was not processed: after a timeout or a 5xx it may already have happened, so it is
 * left to the outbox (at most once).
 */
export function classifyHttp(status: number | null, e: unknown, idempotent: boolean, afterMs?: number | null): Verdict {
  if (status === 429) return { retry: true, afterMs };
  if (status !== null) return { retry: idempotent && RETRYABLE_STATUS.has(status), afterMs };
  return { retry: idempotent && isNetworkOrTimeout(e) };
}

/** A non-2xx response from a plain JSON API. */
export class HttpStatusError extends Error {
  constructor(
    public readonly status: number,
    url: string,
    public readonly retryAfter: number | null,
  ) {
    super(`HTTP ${status} from ${new URL(url).hostname}`);
    this.name = "HttpStatusError";
  }
  get isTransient(): boolean {
    return RETRYABLE_STATUS.has(this.status);
  }
}

/** GET a JSON document with retries (it's a read, so timeouts and 5xx are retried too). */
export async function getJson<T>(url: string, init: SafeFetchInit = {}, policy: RetryPolicy = DEFAULT_RETRY): Promise<T> {
  return withRetry(
    async () => {
      const res = await safeFetch(url, init);
      if (!res.ok) throw new HttpStatusError(res.status, url, retryAfterMs(res.headers.get("retry-after")));
      return (await res.json()) as T;
    },
    (e) => (e instanceof HttpStatusError ? classifyHttp(e.status, e, true, e.retryAfter) : classifyHttp(null, e, true)),
    policy,
  );
}
