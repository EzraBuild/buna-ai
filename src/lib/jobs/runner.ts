import type { Job } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { claimById, claimDue, markDone, markFailed, PermanentError } from "@/lib/jobs/queue";
import { HANDLERS } from "@/lib/jobs/handlers";
import { alertDeveloper } from "@/lib/alerts";

export type JobHandler = (payload: Record<string, unknown>, job: Job) => Promise<unknown>;

export async function runJob(job: Job, now: Date = new Date()): Promise<"done" | "retry" | "dead"> {
  const load = HANDLERS[job.type];
  try {
    if (!load) throw new PermanentError(`No handler for job type "${job.type}"`);
    const handler = await load();
    const result = await handler((job.payload ?? {}) as Record<string, unknown>, job);
    await markDone(job, result ?? null);
    return "done";
  } catch (e) {
    const dead = await markFailed(job, e, now);
    if (!dead) return "retry";
    await onDead(job, e);
    return "dead";
  }
}

async function onDead(job: Job, error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  try {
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
      else stats.dead++;
    }
  }
  return stats;
}

/** Run one job right away (e.g. after the webhook answered). The tick is the safety net. */
export async function runJobNow(jobId: string, workerId = "after"): Promise<void> {
  const job = await claimById(jobId, workerId);
  if (job) await runJob(job);
}
