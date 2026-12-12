import { RetryLaterError } from "@/lib/http";
import { currentContext } from "@/lib/context";
import { db, type Tx } from "@/lib/db";
import type { Job } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";

/**
 * Durable job queue in Postgres (docs/ENGINEERING.md "Idempotency").
 * - Every job has a unique idempotency key, so the same work is never queued twice.
 * - Claims are atomic: one UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED) RETURNING.
 * - Each claim gets a lease (lockedUntil) and a unique token in lockedBy. A job whose lease ran out
 *   (a crashed invocation) is claimed again; the old claim can no longer finish it (fencing).
 * - Failures retry with exponential backoff and jitter; when attempts run out the job is a dead
 *   letter: FAILED, on the Manager's board, and the developer is alerted.
 */

/** How long a claim holds a job. Longer than the longest job (Vercel functions stop at 300 s). */
export const LEASE_MS = 10 * 60_000;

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

/** Queue a job. Returns the job and whether this call created it (false = it already existed). Pass `tx` to queue it atomically with a state change. */
export async function enqueue(input: EnqueueInput, tx?: Tx): Promise<{ job: Job; created: boolean }> {
  const client = tx ?? db;
  const res = await client.job.createMany({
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
  const job = await client.job.findUniqueOrThrow({ where: { idempotencyKey: input.key } });
  // Queued while handling something (a reply to a message, an approval's execution) and due now:
  // the caller runs it right away instead of leaving it for the next tick.
  const ctx = currentContext();
  if (res.count === 1 && ctx?.followUps && job.runAt.getTime() <= Date.now() + 1_000) ctx.followUps.push(job.id);
  return { job, created: res.count === 1 };
}

export async function claimDue(limit: number, workerId: string, now: Date = new Date(), leaseMs = LEASE_MS): Promise<Job[]> {
  const until = new Date(now.getTime() + leaseMs);
  return db.$queryRaw<Job[]>`
    UPDATE jobs SET status = 'RUNNING', "lockedAt" = ${now}, "lockedUntil" = ${until},
      "lockedBy" = ${workerId} || ':' || gen_random_uuid()::text, attempts = attempts + 1
    WHERE id IN (
      SELECT id FROM jobs
      WHERE status = 'PENDING' AND "runAt" <= ${now}
      ORDER BY "runAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING *`;
}

export async function claimById(id: string, workerId: string, now: Date = new Date(), leaseMs = LEASE_MS): Promise<Job | null> {
  const until = new Date(now.getTime() + leaseMs);
  const rows = await db.$queryRaw<Job[]>`
    UPDATE jobs SET status = 'RUNNING', "lockedAt" = ${now}, "lockedUntil" = ${until},
      "lockedBy" = ${workerId} || ':' || gen_random_uuid()::text, attempts = attempts + 1
    WHERE id = ${id} AND status = 'PENDING' AND "runAt" <= ${now}
    RETURNING *`;
  return rows[0] ?? null;
}

/** How long this claim has run (from its lockedAt). */
const ranFor = (job: Job, now: Date = new Date()) => (job.lockedAt ? clampMs(now.getTime() - new Date(job.lockedAt).getTime()) : null);
/**
 * How long it waited past runAt before this claim. Unknown (null) beyond a day: a café's demo clock
 * puts runAt far from real time, and that isn't queueing.
 */
export const waitedFor = (job: Job) => {
  if (!job.lockedAt) return null;
  const ms = new Date(job.lockedAt).getTime() - new Date(job.runAt).getTime();
  return ms > 24 * 3_600_000 ? null : clampMs(ms);
};
/** Timings fit an int column: a café's demo clock can put runAt months away from real time. */
const clampMs = (ms: number) => Math.min(2_147_483_647, Math.max(0, Math.round(ms)));

/** Only the claim that holds the lease may finish the job. */
const held = (job: Job) => ({ id: job.id, status: "RUNNING" as const, lockedBy: job.lockedBy });

/** Returns false when the lease was lost (the job was recovered and claimed again): the result is dropped. */
export async function markDone(job: Job, result: unknown): Promise<boolean> {
  const res = await db.job.updateMany({
    where: held(job),
    data: {
      status: "DONE",
      result: (result ?? null) as Prisma.InputJsonValue,
      finishedAt: new Date(),
      durationMs: ranFor(job),
      queueDelayMs: waitedFor(job),
      lockedAt: null,
      lockedUntil: null,
      lastError: null,
    },
  });
  return res.count === 1;
}

/**
 * Exponential backoff with full jitter: attempt 1 waits up to 30 s, then 1, 2, 4 ... minutes,
 * capped at an hour. Jitter spreads retries so a burst of failures doesn't retry in lockstep.
 */
export function backoffMs(attempts: number, random: () => number = Math.random): number {
  const ceiling = Math.min(60 * 60_000, 30_000 * 2 ** Math.max(0, attempts - 1));
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

/** Returns true if the job is dead (no more retries). */
export async function markFailed(job: Job, error: unknown, now: Date = new Date()): Promise<boolean> {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  // Waiting isn't the job's fault (a model budget, an open breaker, an API rate limit): no attempt used.
  const deferMs = error instanceof DeferError || error instanceof RetryLaterError ? error.delayMs : null;
  if (deferMs !== null) {
    await db.job.updateMany({
      where: held(job),
      data: {
        status: "PENDING",
        attempts: { decrement: 1 },
        runAt: new Date(now.getTime() + deferMs),
        durationMs: ranFor(job, now),
        queueDelayMs: waitedFor(job),
        lockedAt: null,
        lockedUntil: null,
        lastError: message,
      },
    });
    return false;
  }
  const permanent = error instanceof PermanentError;
  if (!permanent && job.attempts < job.maxAttempts) {
    const delay = error instanceof RetryableError && error.delayMs ? error.delayMs : backoffMs(job.attempts);
    await db.job.updateMany({
      where: held(job),
      data: { status: "PENDING", runAt: new Date(now.getTime() + delay), durationMs: ranFor(job, now), queueDelayMs: waitedFor(job), lockedAt: null, lockedUntil: null, lastError: message },
    });
    return false;
  }
  const res = await db.job.updateMany({
    where: held(job),
    data: { status: "FAILED", durationMs: ranFor(job, now), queueDelayMs: waitedFor(job), lockedAt: null, lockedUntil: null, lastError: message, finishedAt: now },
  });
  return res.count === 1;
}

/** RUNNING jobs whose lease ran out (a crashed or frozen invocation) go back to the queue. */
export async function recoverStuck(now: Date = new Date()): Promise<Job[]> {
  return db.$queryRaw<Job[]>`
    UPDATE jobs SET status = 'PENDING', "lockedAt" = NULL, "lockedUntil" = NULL, "lockedBy" = NULL, "runAt" = ${now},
      "lastError" = COALESCE("lastError", '') || ' [lease expired: picked up again]'
    WHERE status = 'RUNNING' AND ("lockedUntil" < ${now} OR ("lockedUntil" IS NULL AND "lockedAt" < ${new Date(now.getTime() - LEASE_MS)}))
    RETURNING *`;
}

/**
 * A Telegram update: recorded in processed_updates and queued in one transaction. A second
 * delivery of the same update_id finds the row and is acknowledged without any work.
 */
export async function acceptUpdate(updateId: number, payload: unknown): Promise<{ job: Job | null; duplicate: boolean }> {
  return db.$transaction(async (tx) => {
    const inserted = await tx.processedUpdate.createMany({ data: [{ updateId: BigInt(updateId) }], skipDuplicates: true });
    if (inserted.count === 0) return { job: null, duplicate: true };
    const { job } = await enqueue({ type: "telegram.update", key: `tg:${updateId}`, payload, maxAttempts: 3 }, tx);
    await tx.processedUpdate.update({ where: { updateId: BigInt(updateId) }, data: { jobId: job.id } });
    return { job, duplicate: false };
  });
}
