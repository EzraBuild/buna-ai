import { db } from "@/lib/db";
import type { Job } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";

/**
 * Durable job queue in Postgres.
 * - Every job has an idempotency key, so the same work is never queued twice.
 * - A job claims itself in one UPDATE ... FOR UPDATE SKIP LOCKED, so two ticks can't run it twice.
 * - Failures retry with backoff; when retries run out the job goes to the board for the Manager.
 */

export class RetryableError extends Error {
  constructor(message: string, public readonly delayMs?: number) {
    super(message);
    this.name = "RetryableError";
  }
}

/** Not the job's fault (e.g. the Gemini free limit): wait and retry without using up an attempt. */
export class DeferError extends Error {
  constructor(message: string, public readonly delayMs = 5 * 60_000) {
    super(message);
    this.name = "DeferError";
  }
}

export class PermanentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentError";
  }
}

export type EnqueueInput = {
  type: string;
  payload: unknown;
  key: string;
  businessId?: string | null;
  runAt?: Date;
  maxAttempts?: number;
  planTaskId?: string;
};

/** Queue a job. Returns the job and whether this call created it (false = it already existed). */
export async function enqueue(input: EnqueueInput): Promise<{ job: Job; created: boolean }> {
  const res = await db.job.createMany({
    data: [
      {
        type: input.type,
        payload: input.payload as Prisma.InputJsonValue,
        idempotencyKey: input.key,
        businessId: input.businessId ?? null,
        runAt: input.runAt ?? new Date(),
        maxAttempts: input.maxAttempts ?? 4,
        planTaskId: input.planTaskId,
      },
    ],
    skipDuplicates: true,
  });
  const job = await db.job.findUniqueOrThrow({ where: { idempotencyKey: input.key } });
  return { job, created: res.count === 1 };
}

export async function claimDue(limit: number, workerId: string, now: Date = new Date()): Promise<Job[]> {
  return db.$queryRaw<Job[]>`
    UPDATE jobs SET status = 'RUNNING', "lockedAt" = ${now}, "lockedBy" = ${workerId}, attempts = attempts + 1
    WHERE id IN (
      SELECT id FROM jobs
      WHERE status = 'PENDING' AND "runAt" <= ${now}
      ORDER BY "runAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *`;
}

export async function claimById(id: string, workerId: string, now: Date = new Date()): Promise<Job | null> {
  const rows = await db.$queryRaw<Job[]>`
    UPDATE jobs SET status = 'RUNNING', "lockedAt" = ${now}, "lockedBy" = ${workerId}, attempts = attempts + 1
    WHERE id = ${id} AND status = 'PENDING' AND "runAt" <= ${now}
    RETURNING *`;
  return rows[0] ?? null;
}

export async function markDone(job: Job, result: unknown): Promise<void> {
  await db.job.updateMany({
    where: { id: job.id, status: "RUNNING" },
    data: {
      status: "DONE",
      result: (result ?? null) as Prisma.InputJsonValue,
      finishedAt: new Date(),
      lockedAt: null,
      lastError: null,
    },
  });
}

export function backoffMs(attempts: number): number {
  // 1 min, 4 min, 9 min, 16 min ... capped at 1 hour
  return Math.min(60, attempts * attempts) * 60_000;
}

/** Returns true if the job is dead (no more retries). */
export async function markFailed(job: Job, error: unknown, now: Date = new Date()): Promise<boolean> {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  if (error instanceof DeferError) {
    await db.job.updateMany({
      where: { id: job.id, status: "RUNNING" },
      data: {
        status: "PENDING",
        attempts: { decrement: 1 },
        runAt: new Date(now.getTime() + error.delayMs),
        lockedAt: null,
        lastError: message,
      },
    });
    return false;
  }
  const permanent = error instanceof PermanentError;
  if (!permanent && job.attempts < job.maxAttempts) {
    const delay = error instanceof RetryableError && error.delayMs ? error.delayMs : backoffMs(job.attempts);
    await db.job.updateMany({
      where: { id: job.id, status: "RUNNING" },
      data: { status: "PENDING", runAt: new Date(now.getTime() + delay), lockedAt: null, lastError: message },
    });
    return false;
  }
  await db.job.updateMany({
    where: { id: job.id, status: "RUNNING" },
    data: { status: "FAILED", lockedAt: null, lastError: message, finishedAt: now },
  });
  return true;
}

/** Jobs stuck RUNNING for more than 15 minutes (a crashed invocation) go back to the queue. */
export async function recoverStuck(now: Date = new Date()): Promise<Job[]> {
  const cutoff = new Date(now.getTime() - 15 * 60_000);
  return db.$queryRaw<Job[]>`
    UPDATE jobs SET status = 'PENDING', "lockedAt" = NULL, "runAt" = ${now},
      "lastError" = COALESCE("lastError", '') || ' [recovered after being stuck]'
    WHERE status = 'RUNNING' AND "lockedAt" < ${cutoff}
    RETURNING *`;
}
