import { db } from "@/lib/db";
import { DeferError } from "@/lib/jobs/queue";

/**
 * Circuit breakers for outside services (docs/ENGINEERING.md). State lives in Postgres so every
 * server instance shares it.
 *
 * closed     calls go through; each transient failure counts, a success resets the count.
 * open       after `threshold` failures in a row: calls are refused (CircuitOpenError, a DeferError,
 *            so jobs wait without using an attempt) until `openUntil`.
 * half-open  after the cooldown the next call goes through; a failure opens it again at once,
 *            a success closes it.
 */
export type BreakerConfig = { threshold: number; cooldownMs: number };

export const BREAKERS = {
  model: { threshold: 5, cooldownMs: 5 * 60_000 },
  platform: { threshold: 5, cooldownMs: 10 * 60_000 },
} satisfies Record<string, BreakerConfig>;

export class CircuitOpenError extends DeferError {
  constructor(
    public readonly breaker: string,
    public readonly openUntil: Date,
    now: Date = new Date(),
  ) {
    super(`${breaker} is failing; calls are paused until ${openUntil.toISOString()}.`, Math.max(30_000, openUntil.getTime() - now.getTime()));
    this.name = "CircuitOpenError";
  }
}

/** Throws CircuitOpenError while the breaker is open. */
export async function assertClosed(name: string, now: Date = new Date()): Promise<void> {
  const b = await db.circuitBreaker.findUnique({ where: { name } });
  if (b?.openUntil && b.openUntil > now) throw new CircuitOpenError(name, b.openUntil, now);
}

/** Count a transient failure; returns true when this failure opened the breaker. */
export async function recordFailure(name: string, error: string, cfg: BreakerConfig, now: Date = new Date()): Promise<boolean> {
  const openUntil = new Date(now.getTime() + cfg.cooldownMs);
  const rows = await db.$queryRaw<{ failures: number; opened: boolean }[]>`
    INSERT INTO circuit_breakers (name, failures, "openUntil", "lastError", "updatedAt")
    VALUES (${name}, 1, ${cfg.threshold <= 1 ? openUntil : null}, ${error.slice(0, 500)}, ${now})
    ON CONFLICT (name) DO UPDATE SET
      failures = circuit_breakers.failures + 1,
      "openUntil" = CASE WHEN circuit_breakers.failures + 1 >= ${cfg.threshold} THEN ${openUntil} ELSE circuit_breakers."openUntil" END,
      "lastError" = EXCLUDED."lastError",
      "updatedAt" = EXCLUDED."updatedAt"
    RETURNING failures, (failures = ${cfg.threshold} OR (failures > ${cfg.threshold})) AS opened`;
  return Boolean(rows[0]?.opened);
}

/** A success closes the breaker (one write, only when there is something to reset). */
export async function recordSuccess(name: string): Promise<void> {
  await db.circuitBreaker.updateMany({ where: { name, OR: [{ failures: { gt: 0 } }, { openUntil: { not: null } }] }, data: { failures: 0, openUntil: null } });
}
