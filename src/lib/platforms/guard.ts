import { isNetworkOrTimeout, RetryLaterError } from "@/lib/http";

/**
 * Every call to an outside platform goes through callPlatform (docs/ENGINEERING.md "Outside APIs"):
 * the platform's circuit breaker is checked first, transient failures (rate limits, 5xx, timeouts)
 * count towards opening it, and a success closes it. Auth and validation errors don't count: they
 * are the café's problem (reconnect), not the platform's.
 */
export type PlatformService = "telegram" | "meta" | "tiktok" | "open-meteo";

export function isTransientPlatformError(e: unknown): boolean {
  if (e instanceof RetryLaterError) return true;
  if ((e as { isTransient?: unknown } | null)?.isTransient === true) return true;
  return isNetworkOrTimeout(e) || (e instanceof Error && e.name === "AmbiguousCallError");
}

export async function callPlatform<T>(service: PlatformService, fn: () => Promise<T>): Promise<T> {
  // Loaded lazily: the circuit breaker lives in the database.
  const { assertClosed, recordFailure, recordSuccess, BREAKERS } = await import("@/lib/circuit");
  const name = `platform:${service}`;
  await assertClosed(name);
  try {
    const out = await fn();
    await recordSuccess(name);
    return out;
  } catch (e) {
    if (isTransientPlatformError(e)) {
      const message = e instanceof Error ? e.message : String(e);
      const opened = await recordFailure(name, message, BREAKERS.platform);
      if (opened) {
        const { alertDeveloper } = await import("@/lib/alerts");
        await alertDeveloper({ kind: "circuit_open", severity: "warning", message: `${service} failed ${BREAKERS.platform.threshold} times in a row; calls pause for ${BREAKERS.platform.cooldownMs / 60_000} minutes. Last error: ${message.slice(0, 300)}`, dedupeKey: `circuit:${name}:${Math.floor(Date.now() / BREAKERS.platform.cooldownMs)}` });
      }
    }
    throw e;
  }
}
