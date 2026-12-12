import { log } from "@/lib/log";
import type { Job } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { claimById, claimDue, markDone, markFailed, PermanentError, waitedFor } from "@/lib/jobs/queue";
import { HANDLERS } from "@/lib/jobs/handlers";
import { alertDeveloper } from "@/lib/alerts";
import { runWithContext } from "@/lib/context";

export type JobHandler = (payload: Record<string, unknown>, job: Job) => Promise<unknown>;

export async function runJob(job: Job, now: Date = new Date()): Promise<"done" | "retry" | "dead" | "lost"> {
  return runWithContext({ jobId: job.id, jobType: job.type, businessId: job.businessId }, () => runJobInContext(job, now));
}

async function runJobInContext(job: Job, now: Date): Promise<"done" | "retry" | "dead" | "lost"> {
  const load = HANDLERS[job.type];
  const started = Date.now();
  const timing = () => ({ attempt: job.attempts, ms: Date.now() - started, queueDelayMs: waitedFor(job) });
  try {
    if (!load) throw new PermanentError(`No handler for job type "${job.type}"`);
    const handler = await load();
    const result = await handler((job.payload ?? {}) as Record<string, unknown>, job);
    // The lease ran out and another worker took the job: this run's result is dropped.
    const kept = await markDone(job, result ?? null);
    log.info(kept ? "job.done" : "job.lost", timing());
    return kept ? "done" : "lost";
  } catch (e) {
    const dead = await markFailed(job, e, now);
    log[dead ? "error" : "warn"](dead ? "job.dead" : "job.retry", { ...timing(), error: e });
    if (!dead) return "retry";
    await onDead(job, e);
    return "dead";
  }
}

/** A dead letter: retries are used up. It goes to the board (for the Manager) and to the developer. */
async function onDead(job: Job, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  try {
    if (!job.planTaskId && job.businessId) {
      await db.boardItem.create({
        data: {
          businessId: job.businessId,
          fromAgent: "runtime",
          kind: "TASK_FAILED",
          title: `Background job ${job.type} failed after ${job.attempts} attempts`,
          body: message.slice(0, 1000),
          data: { jobId: job.id, type: job.type },
          dedupeKey: `job-dead:${job.id}`,
        },
      }).catch(() => {});
    }
    if (job.planTaskId) {
      const task = await db.planTask.update({ where: { id: job.planTaskId }, data: { status: "FAILED", error: message.slice(0, 1000), finishedAt: new Date() } });
      await db.boardItem.create({
        data: {
          businessId: task.businessId,
          goalId: task.goalId,
          fromAgent: task.agent,
          kind: "TASK_FAILED",
          title: `Task ${task.key} (${task.capability}) failed`,
          body: message.slice(0, 1000),
          data: { taskId: task.id, jobId: job.id },
          dedupeKey: `task-failed:${task.id}`,
        },
      }).catch(() => {});
    }
  } finally {
    await alertDeveloper({
      kind: "job_failed",
      message: `Job ${job.type} (${job.id}) failed after ${job.attempts} attempts: ${message.slice(0, 500)}`,
      businessId: job.businessId,
      severity: "warning",
      dedupeKey: `job-dead:${job.id}`,
    });
  }
}

/** Run due jobs until none are left or the time budget is spent. */
export async function drain(opts: { maxMs: number; workerId: string; maxJobs?: number; now?: () => Date }): Promise<{ ran: number; done: number; retried: number; dead: number }> {
  const started = Date.now();
  const stats = { ran: 0, done: 0, retried: 0, dead: 0 };
  const now = opts.now ?? (() => new Date());
  while (Date.now() - started < opts.maxMs && stats.ran < (opts.maxJobs ?? 200)) {
    const batch = await claimDue(4, opts.workerId, now());
    if (batch.length === 0) break;
    const results = await Promise.all(batch.map((j) => runJob(j, now())));
    for (const r of results) {
      stats.ran++;
      if (r === "done") stats.done++;
      else if (r === "retry") stats.retried++;
      else if (r === "dead") stats.dead++;
    }
  }
  return stats;
}

/** Run one job right away (e.g. after the webhook answered). The tick is the safety net. */
/**
 * Run one job now (the webhook does this right after answering Telegram), then the jobs it queued
 * that are due now (the reply to a customer, an approval's execution), so nothing waits for the
 * next tick. Up to 3 levels deep; the tick is still the safety net.
 */
export async function runJobNow(jobId: string, workerId = "after", opts: { followUps?: boolean; depth?: number } = {}): Promise<void> {
  const job = await claimById(jobId, workerId);
  if (!job) return;
  const followUps: string[] = [];
  await runWithContext({ followUps }, () => runJob(job));
  const depth = opts.depth ?? 0;
  if (opts.followUps === false || depth >= 3) return;
  for (const id of followUps) await runJobNow(id, workerId, { depth: depth + 1 });
}
