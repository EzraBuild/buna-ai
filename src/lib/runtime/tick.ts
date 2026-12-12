import { db } from "@/lib/db";
import { recoverStuck } from "@/lib/jobs/queue";
import { drain } from "@/lib/jobs/runner";
import { alertDeveloper } from "@/lib/alerts";
import { expireCodes } from "@/lib/attribution/claim";

/**
 * The scheduler's heartbeat (cron-job.org, every 5 minutes). Each step is idempotent:
 * duties are queued with keys like "brief:<business>:<day>", so a late or repeated tick
 * never sends anything twice.
 */
export type TickSummary = {
  recovered: number;
  businesses: number;
  scheduled: number;
  jobs: { ran: number; done: number; retried: number; dead: number };
  outbox: { sent: number; failed: number; uncertain: number };
  /** The bot's webhook: "set" (just registered), "ok", "skipped" (no bot configured) or "error". */
  telegram: string;
  errors: string[];
  ms: number;
};

export async function runTick(opts: { maxMs?: number; workerId?: string } = {}): Promise<TickSummary> {
  const started = Date.now();
  const maxMs = opts.maxMs ?? 50_000;
  const workerId = opts.workerId ?? `tick-${started}`;
  const errors: string[] = [];

  const stuck = await recoverStuck();
  for (const j of stuck) {
    await alertDeveloper({ kind: "job_stuck", message: `Job ${j.type} (${j.id}) outlived its lease and has been re-queued.`, businessId: j.businessId, dedupeKey: `stuck:${j.id}:${j.attempts}` });
  }

  const businesses = await db.business.findMany({ where: { setupCompletedAt: { not: null } }, orderBy: { createdAt: "asc" } });
  let scheduled = 0;
  for (const business of businesses) {
    try {
      await expireCodes(business);
      const { scheduleDuties } = await import("@/lib/runtime/duties");
      scheduled += await scheduleDuties(business);
    } catch (e) {
      const message = `${business.name}: ${e instanceof Error ? e.message : String(e)}`;
      errors.push(message);
      await alertDeveloper({ kind: "tick_business_error", message, businessId: business.id, dedupeKey: `tick-err:${business.id}:${new Date().toISOString().slice(0, 13)}` });
    }
    if (Date.now() - started > maxMs / 2) break; // leave time to run jobs
  }

  const jobs = await drain({ maxMs: Math.max(5_000, maxMs - (Date.now() - started)), workerId });
  await import("@/lib/rate-limit").then((m) => m.pruneRateLimits()).catch(() => 0);
  // Intents recorded in a transaction whose immediate dispatch didn't happen (a crash, a timeout).
  const { dispatchOutbox } = await import("@/lib/outbox");
  const outbox = await dispatchOutbox({ limit: 50 }).catch((e) => {
    errors.push(`outbox: ${e instanceof Error ? e.message : String(e)}`);
    return { sent: 0, failed: 0, uncertain: 0 };
  });
  // The deployment keeps its own Telegram webhook registered (its secret never leaves the server).
  const telegram = await import("@/lib/telegram/setup")
    .then((m) => m.ensureTelegramWebhook())
    .catch((e) => {
      errors.push(`telegram webhook: ${e instanceof Error ? e.message : String(e)}`);
      return "error";
    });
  // Reliability: webhook error spikes every tick, the SLOs once an hour.
  await import("@/lib/metrics")
    .then((m) => m.checkReliability())
    .catch((e) => errors.push(`reliability: ${e instanceof Error ? e.message : String(e)}`));
  const summary = { recovered: stuck.length, businesses: businesses.length, scheduled, jobs, outbox, telegram, errors, ms: Date.now() - started };
  await db.heartbeat.upsert({ where: { name: "tick" }, create: { name: "tick", at: new Date(), data: summary }, update: { at: new Date(), data: summary } }).catch(() => {});
  return summary;
}
