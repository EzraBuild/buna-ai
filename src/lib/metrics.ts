import { db } from "@/lib/db";
import { businessNow } from "@/lib/time";

/**
 * Metrics and service level objectives (docs/DESIGN.md "System architecture and reliability",
 * docs/ENGINEERING.md "Observability"). Computed from the database, so they need no metrics
 * service: job timings are stored on each job, webhook response times on each processed update.
 */

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/** Nearest-rank percentile; null for no data. */
export function percentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))];
}

export type JobMetrics = {
  finished: number;
  done: number;
  failed: number;
  failureRate: number | null;
  p50Ms: number | null;
  p95Ms: number | null;
  p95QueueDelayMs: number | null;
  byType: Record<string, { done: number; failed: number; p95Ms: number | null }>;
};

/** Jobs that finished (done or dead-lettered) since `since`. */
export async function jobMetrics(since: Date): Promise<JobMetrics> {
  const rows = await db.job.findMany({ where: { status: { in: ["DONE", "FAILED"] }, finishedAt: { gte: since } }, select: { type: true, status: true, durationMs: true, queueDelayMs: true } });
  const byType: JobMetrics["byType"] = {};
  for (const type of new Set(rows.map((r) => r.type))) {
    const of = rows.filter((r) => r.type === type);
    byType[type] = { done: of.filter((r) => r.status === "DONE").length, failed: of.filter((r) => r.status === "FAILED").length, p95Ms: percentile(of.flatMap((r) => (r.durationMs === null ? [] : [r.durationMs])), 95) };
  }
  const durations = rows.flatMap((r) => (r.durationMs === null ? [] : [r.durationMs]));
  const failed = rows.filter((r) => r.status === "FAILED").length;
  return {
    finished: rows.length,
    done: rows.length - failed,
    failed,
    failureRate: rows.length ? failed / rows.length : null,
    p50Ms: percentile(durations, 50),
    p95Ms: percentile(durations, 95),
    p95QueueDelayMs: percentile(rows.flatMap((r) => (r.queueDelayMs === null ? [] : [r.queueDelayMs])), 95),
    byType,
  };
}

export type Slo = { key: string; name: string; target: string; actual: string; met: boolean | null; samples: number };

const pct = (x: number) => `${(Math.floor(x * 1000) / 10).toFixed(1)}%`;

/**
 * The three SLOs in the design.
 * 1. Approved posts published within 5 minutes of their slot: 99% each week (per café clock).
 *    Kits (the owner posts by hand) and skipped posts are not counted; late, failed and overdue
 *    approved posts count against it.
 * 2. Webhook response time under 1 second for 95% of requests (last 7 days).
 * 3. Claim and redeem flow available 99.5% each month: the share of Telegram updates (claims,
 *    codes, button taps) processed without a dead letter in the last 30 days.
 */
export async function sloReport(now: Date = new Date()): Promise<Slo[]> {
  // 1. Posts on time
  const businesses = await db.business.findMany({ select: { id: true, clockOffsetMinutes: true } });
  let due = 0;
  let onTime = 0;
  for (const b of businesses) {
    const bNow = businessNow(b, now);
    const posts = await db.post.findMany({
      where: { businessId: b.id, scheduledAt: { gte: new Date(bNow.getTime() - 7 * DAY), lte: new Date(bNow.getTime() - 5 * MIN) }, status: { in: ["PUBLISHED", "APPROVED", "PUBLISHING", "FAILED"] } },
      select: { status: true, scheduledAt: true, publishedAt: true },
    });
    for (const p of posts) {
      due++;
      if (p.status === "PUBLISHED" && p.publishedAt && p.publishedAt.getTime() - p.scheduledAt.getTime() <= 5 * MIN) onTime++;
    }
  }
  // 2. Webhook p95
  const webhook = await db.processedUpdate.findMany({ where: { receivedAt: { gte: new Date(now.getTime() - 7 * DAY) }, durationMs: { not: null } }, select: { durationMs: true } });
  const p95 = percentile(webhook.map((w) => w.durationMs!), 95);
  // 3. Claim and redeem availability
  const updates = await db.job.groupBy({ by: ["status"], where: { type: "telegram.update", status: { in: ["DONE", "FAILED"] }, finishedAt: { gte: new Date(now.getTime() - 30 * DAY) } }, _count: true });
  const ok = updates.find((u) => u.status === "DONE")?._count ?? 0;
  const bad = updates.find((u) => u.status === "FAILED")?._count ?? 0;
  return [
    { key: "posts_on_time", name: "Approved posts published within 5 minutes of their slot", target: "99% each week", actual: due ? pct(onTime / due) : "no posts due", met: due ? onTime / due >= 0.99 : null, samples: due },
    { key: "webhook_p95", name: "Webhook response time under 1 second", target: "95% of requests", actual: p95 === null ? "no requests" : `p95 ${p95} ms`, met: p95 === null ? null : p95 < 1000, samples: webhook.length },
    { key: "claim_redeem_available", name: "Claim and redeem flow available", target: "99.5% each month", actual: ok + bad ? pct(ok / (ok + bad)) : "no traffic", met: ok + bad ? ok / (ok + bad) >= 0.995 : null, samples: ok + bad },
  ];
}

/** Webhook errors in the last 15 minutes: a spike is five or more failures and over 20% of updates. */
export async function webhookErrorSpike(now: Date = new Date()): Promise<{ failed: number; total: number; spike: boolean }> {
  const since = new Date(now.getTime() - 15 * MIN);
  const rows = await db.job.groupBy({ by: ["status"], where: { type: "telegram.update", finishedAt: { gte: since }, status: { in: ["DONE", "FAILED"] } }, _count: true });
  const failed = rows.find((r) => r.status === "FAILED")?._count ?? 0;
  const total = rows.reduce((n, r) => n + r._count, 0);
  return { failed, total, spike: failed >= 5 && failed / total > 0.2 };
}

/** Hourly in the tick: refresh the SLO report and alert on a missed SLO (once a day each) or a webhook error spike. */
export async function checkReliability(now: Date = new Date()): Promise<{ checked: boolean; missed: string[] }> {
  const { alertDeveloper } = await import("@/lib/alerts");
  const spike = await webhookErrorSpike(now);
  if (spike.spike) {
    await alertDeveloper({ kind: "webhook_errors", severity: "critical", message: `${spike.failed} of ${spike.total} Telegram updates failed in the last 15 minutes.`, dedupeKey: `webhook-spike:${now.toISOString().slice(0, 13)}` });
  }
  const last = await db.heartbeat.findUnique({ where: { name: "slo" } });
  if (last && now.getTime() - last.at.getTime() < 60 * MIN) return { checked: false, missed: [] };
  const report = await sloReport(now);
  await db.heartbeat.upsert({ where: { name: "slo" }, create: { name: "slo", at: now, data: report }, update: { at: now, data: report } });
  const missed = report.filter((s) => s.met === false);
  for (const s of missed) {
    await alertDeveloper({ kind: "slo_missed", severity: "warning", message: `SLO missed: ${s.name} (target ${s.target}, actual ${s.actual}, ${s.samples} samples).`, dedupeKey: `slo:${s.key}:${now.toISOString().slice(0, 10)}` });
  }
  return { checked: true, missed: missed.map((s) => s.key) };
}
