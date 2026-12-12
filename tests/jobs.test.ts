import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { enqueue, claimDue, claimById, markFailed, recoverStuck, RetryableError, DeferError } from "@/lib/jobs/queue";
import { registerHandler } from "@/lib/jobs/handlers";
import { drain } from "@/lib/jobs/runner";
import { hasDb, resetDb } from "./helpers";

describe.skipIf(!hasDb)("job queue", () => {
  beforeEach(resetDb);

  it("never queues the same work twice", async () => {
    const a = await enqueue({ type: "x", key: "k1", payload: {} });
    const b = await enqueue({ type: "x", key: "k1", payload: { other: true } });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.job.id).toBe(a.job.id);
    expect(await db.job.count()).toBe(1);
  });

  it("lets only one worker claim a job", async () => {
    const { job } = await enqueue({ type: "x", key: "k2", payload: {} });
    const [w1, w2, w3] = await Promise.all([claimDue(5, "w1"), claimDue(5, "w2"), claimById(job.id, "w3")]);
    const claims = [...w1, ...w2, ...(w3 ? [w3] : [])];
    expect(claims).toHaveLength(1);
  });

  it("retries with backoff, then gives up and alerts", async () => {
    let calls = 0;
    registerHandler("test.flaky", async () => async () => {
      calls++;
      throw new RetryableError("boom");
    });
    await enqueue({ type: "test.flaky", key: "flaky", payload: {}, maxAttempts: 2 });
    const far = new Date(Date.now() + 24 * 3600_000);
    await drain({ maxMs: 5000, workerId: "t" });
    let job = await db.job.findUniqueOrThrow({ where: { idempotencyKey: "flaky" } });
    expect(job.status).toBe("PENDING");
    expect(job.runAt.getTime()).toBeGreaterThan(Date.now());
    await drain({ maxMs: 5000, workerId: "t", now: () => far });
    job = await db.job.findUniqueOrThrow({ where: { idempotencyKey: "flaky" } });
    expect(job.status).toBe("FAILED");
    expect(calls).toBe(2);
    expect(await db.alert.count({ where: { kind: "job_failed" } })).toBe(1);
  });

  it("waits without using an attempt when Gemini is busy", async () => {
    const { job } = await enqueue({ type: "x", key: "defer", payload: {}, maxAttempts: 1 });
    const [claimed] = await claimDue(1, "w");
    await markFailed(claimed, new DeferError("quota"));
    const after = await db.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.status).toBe("PENDING");
    expect(after.attempts).toBe(0);
  });

  it("re-queues jobs stuck for more than 15 minutes", async () => {
    const { job } = await enqueue({ type: "x", key: "stuck", payload: {} });
    await db.job.update({ where: { id: job.id }, data: { status: "RUNNING", lockedAt: new Date(Date.now() - 20 * 60_000) } });
    const recovered = await recoverStuck();
    expect(recovered.map((j) => j.id)).toEqual([job.id]);
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("PENDING");
  });
});

describe("Job timings", () => {
  it("stay meaningful when a demo clock puts runAt a year away", async () => {
    const { waitedFor } = await import("@/lib/jobs/queue");
    const job = { lockedAt: new Date("2027-01-01T00:00:00Z"), runAt: new Date("2026-01-01T00:00:00Z") } as Parameters<typeof waitedFor>[0];
    expect(waitedFor(job)).toBeNull(); // not queueing: the clock moved
    expect(waitedFor({ ...job, runAt: new Date("2028-01-01T00:00:00Z") })).toBe(0);
    expect(waitedFor({ ...job, runAt: new Date("2026-12-31T23:59:58Z") })).toBe(2000);
  });
});
