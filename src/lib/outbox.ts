import { randomUUID } from "node:crypto";
import { db, type Tx } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { RetryableError } from "@/lib/jobs/queue";

/**
 * The outbox (docs/ENGINEERING.md "Idempotency"). Every outside side effect is recorded under a
 * unique key before it happens; the external id is stored after it succeeds.
 *
 *   PENDING ──claim──▶ SENDING ──ok──▶ SENT (externalId stored; a retry returns it, never re-sends)
 *                          │
 *                          ├─ the API said no ─▶ FAILED (safe to try again)
 *                          └─ crashed or timed out mid-call ─▶ UNCERTAIN (never re-sent; the developer is told)
 *
 * Delivery is therefore at most once for anything that might have reached the outside world.
 */

export type OutboxStatus = "PENDING" | "SENDING" | "SENT" | "FAILED" | "UNCERTAIN";
export type OnceResult<T> = { externalId: string | null; result: T | null; replay: boolean; uncertain: boolean };
export type OnceMeta = { businessId?: string | null; kind: string; target?: string | null; payload?: unknown; leaseMs?: number };

/** A call that failed in a way where the request may still have reached the other side. */
export class AmbiguousCallError extends Error {
  constructor(message: string, public readonly cause?: unknown) {
    super(message);
    this.name = "AmbiguousCallError";
  }
}

const DEFAULT_LEASE_MS = 2 * 60_000;

function isAmbiguous(e: unknown): boolean {
  if (e instanceof AmbiguousCallError) return true;
  const name = e instanceof Error ? e.name : "";
  return name === "TimeoutError" || name === "AbortError";
}

type Row = { id: string; status: OutboxStatus; externalId: string | null; result: unknown; leaseUntil: Date | null; attempts: number };

/**
 * Run `call` at most once for `key`. A second call with the same key (a retried job, a duplicate
 * delivery) gets the stored result back without calling again.
 */
export async function once<T>(key: string, meta: OnceMeta, call: () => Promise<{ externalId: string | null; result?: T }>): Promise<OnceResult<T>> {
  const lease = new Date(Date.now() + (meta.leaseMs ?? DEFAULT_LEASE_MS));
  const payload = meta.payload === undefined ? null : JSON.stringify(meta.payload);
  const claimed = await db.$queryRaw<Row[]>`
    INSERT INTO outbox (id, key, "businessId", kind, target, payload, status, attempts, "leaseUntil", "createdAt")
    VALUES (${randomUUID()}, ${key}, ${meta.businessId ?? null}, ${meta.kind}, ${meta.target ?? null}, ${payload}::jsonb, 'SENDING', 1, ${lease}, now())
    ON CONFLICT (key) DO UPDATE
      SET status = 'SENDING', attempts = outbox.attempts + 1, "leaseUntil" = EXCLUDED."leaseUntil", "lastError" = NULL
      WHERE outbox.status IN ('PENDING', 'FAILED')
    RETURNING id, status, "externalId", result, "leaseUntil", attempts`;

  if (claimed.length === 0) {
    const row = await db.outboxMessage.findUniqueOrThrow({ where: { key } });
    if (row.status === "SENT") return { externalId: row.externalId, result: (row.result as T) ?? null, replay: true, uncertain: false };
    if (row.status === "UNCERTAIN") return { externalId: null, result: null, replay: true, uncertain: true };
    if (row.status === "SENDING" && row.leaseUntil && row.leaseUntil > new Date()) {
      throw new RetryableError(`Outbox ${key} is being sent by another worker`, 15_000);
    }
    // SENDING with an expired lease: an earlier attempt crashed after it may have reached the API.
    const marked = await db.outboxMessage.updateMany({ where: { key, status: "SENDING", leaseUntil: { lt: new Date() } }, data: { status: "UNCERTAIN", lastError: "The earlier attempt stopped mid-call; not sent again" } });
    if (marked.count === 1) await reportUncertain(key, meta);
    return { externalId: null, result: null, replay: true, uncertain: true };
  }

  const id = claimed[0].id;
  try {
    const out = await call();
    await db.outboxMessage.update({
      where: { id },
      data: { status: "SENT", externalId: out.externalId, result: (out.result ?? null) as Prisma.InputJsonValue, sentAt: new Date(), leaseUntil: null },
    });
    return { externalId: out.externalId, result: out.result ?? null, replay: false, uncertain: false };
  } catch (e) {
    const message = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    if (isAmbiguous(e)) {
      await db.outboxMessage.update({ where: { id }, data: { status: "UNCERTAIN", lastError: message.slice(0, 1000), leaseUntil: null } });
      await reportUncertain(key, meta);
      return { externalId: null, result: null, replay: false, uncertain: true };
    }
    await db.outboxMessage.update({ where: { id }, data: { status: "FAILED", lastError: message.slice(0, 1000), leaseUntil: null } });
    throw e;
  }
}

async function reportUncertain(key: string, meta: OnceMeta) {
  const { alertDeveloper } = await import("@/lib/alerts");
  await alertDeveloper({
    kind: "outbox_uncertain",
    message: `A ${meta.kind} (${key}) may or may not have gone out: the attempt stopped mid-call. It was not repeated. Check ${meta.target ?? "the target"} by hand.`,
    businessId: meta.businessId ?? null,
    severity: "warning",
    dedupeKey: `outbox-uncertain:${key}`,
  }).catch(() => {});
}

// --- Transactional intents -------------------------------------------------

export type Intent = { key: string; businessId?: string | null; kind: IntentKind; target?: string | null; payload: Record<string, unknown> };
export type IntentKind = "telegram.send";

/**
 * Record an outside call in the same transaction as the state change that causes it. If the
 * transaction rolls back, nothing is sent; if it commits, the dispatcher sends it exactly once.
 */
export async function recordIntent(tx: Tx, intent: Intent): Promise<void> {
  await tx.outboxMessage.createMany({
    data: [{ key: intent.key, businessId: intent.businessId ?? null, kind: intent.kind, target: intent.target ?? null, payload: intent.payload as Prisma.InputJsonValue, status: "PENDING" }],
    skipDuplicates: true,
  });
}

type Performer = (payload: Record<string, unknown>) => Promise<{ externalId: string | null; result?: unknown }>;

const PERFORMERS: Record<IntentKind, Performer> = {
  "telegram.send": async (p) => {
    const { rawSendMessage } = await import("@/lib/telegram/api");
    const m = await rawSendMessage(String(p.chatId), String(p.text), (p.opts ?? {}) as Parameters<typeof rawSendMessage>[2]);
    return { externalId: String(m.message_id), result: m };
  },
};

/** Send pending intents. Runs right after the transaction commits, and on every tick as the safety net. */
export async function dispatchOutbox(opts: { limit?: number; keys?: string[] } = {}): Promise<{ sent: number; failed: number; uncertain: number }> {
  const rows = await db.outboxMessage.findMany({
    where: { status: { in: ["PENDING", "FAILED"] }, attempts: { lt: 5 }, kind: { in: Object.keys(PERFORMERS) }, ...(opts.keys ? { key: { in: opts.keys } } : {}) },
    orderBy: { createdAt: "asc" },
    take: opts.limit ?? 50,
  });
  const stats = { sent: 0, failed: 0, uncertain: 0 };
  for (const row of rows) {
    try {
      const res = await once(row.key, { businessId: row.businessId, kind: row.kind, target: row.target }, () => PERFORMERS[row.kind as IntentKind]((row.payload ?? {}) as Record<string, unknown>));
      if (res.uncertain) stats.uncertain++;
      else stats.sent++;
    } catch {
      stats.failed++;
    }
  }
  return stats;
}
