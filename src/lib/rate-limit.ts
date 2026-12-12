import { db } from "@/lib/db";

/**
 * Rate limits (docs/ENGINEERING.md "Security"): fixed windows counted in Postgres with one atomic
 * upsert, so every server instance sees the same count.
 */
export type Limit = { limit: number; windowMs: number };

export const LIMITS = {
  /** Offer claims by one Telegram user at one café. */
  claim: { limit: 10, windowMs: 10 * 60_000 },
  /** Messages to the Concierge from one Telegram user at one café. */
  concierge: { limit: 20, windowMs: 10 * 60_000 },
  /** Codes one staff member sends (stops guessing codes at the counter). */
  redeem: { limit: 40, windowMs: 10 * 60_000 },
} satisfies Record<string, Limit>;

export type RateResult = { allowed: boolean; count: number; limit: number; resetAt: Date };

export async function hit(key: string, l: Limit, now: Date = new Date()): Promise<RateResult> {
  const windowStart = new Date(Math.floor(now.getTime() / l.windowMs) * l.windowMs);
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO rate_limits (key, "windowStart", count) VALUES (${key}, ${windowStart}, 1)
    ON CONFLICT (key, "windowStart") DO UPDATE SET count = rate_limits.count + 1
    RETURNING count`;
  const count = Number(rows[0]?.count ?? 1);
  return { allowed: count <= l.limit, count, limit: l.limit, resetAt: new Date(windowStart.getTime() + l.windowMs) };
}

/** Drop windows older than a day (run by the tick). */
export async function pruneRateLimits(now: Date = new Date()): Promise<number> {
  return db.rateLimitBucket.deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - 24 * 3_600_000) } } }).then((r) => r.count);
}
