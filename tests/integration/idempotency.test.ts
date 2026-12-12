import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { HANDLERS } from "@/lib/jobs/handlers";
import { claimDue, enqueue, markDone, recoverStuck } from "@/lib/jobs/queue";
import { drain } from "@/lib/jobs/runner";
import { runTick } from "@/lib/runtime/tick";
import { gate } from "@/lib/runtime/policy";
import { decideApproval, executeApproval } from "@/lib/runtime/approvals";
import { claimCampaign, upsertCustomer } from "@/lib/attribution/claim";
import { redeemCode } from "@/lib/attribution/redeem";
import { savePlanVersion, activatePlan, StalePlanError } from "@/lib/runtime/plans";
import { sendMessage } from "@/lib/telegram/api";
import { TelegramError } from "@/lib/telegram/api";
import { runWithContext } from "@/lib/context";
import { once } from "@/lib/outbox";
import { addisDate } from "@/lib/time";
import { activeCampaign, clockAt, customerUser, goalFor, makeCafe, offerInput, resetDb, tgRecorder } from "./fixtures";
import type { JobHandler } from "@/lib/jobs/runner";

// next/server's after() needs a request scope; outside Next it would throw.
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));
const { POST: webhook } = await import("@/app/api/telegram/webhook/route");

const register = (type: string, handler: JobHandler) => {
  HANDLERS[type] = async () => handler;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  await resetDb();
  tgRecorder().clear();
  tgRecorder().failFor = null;
});

describe("Telegram webhook", () => {
  it("processes the same update once, however many times Telegram delivers it", async () => {
    const update = { update_id: 777_001, message: { message_id: 1, date: 0, chat: { id: 5555, type: "private" }, from: { id: 5555, first_name: "Abel" }, text: "/start" } };
    const deliver = () => webhook(new Request("http://x/api/telegram/webhook", { method: "POST", headers: { "x-telegram-bot-api-secret-token": "test-webhook-secret" }, body: JSON.stringify(update) }));
    // Three deliveries racing each other, as when Telegram retries a slow answer.
    const responses = await Promise.all([deliver(), deliver(), deliver()]);
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    const bodies = await Promise.all(responses.map((r) => r.json()));
    expect(bodies.filter((b) => b.duplicate === false)).toHaveLength(1);
    expect(await db.processedUpdate.count()).toBe(1);
    expect(await db.job.count({ where: { idempotencyKey: "tg:777001" } })).toBe(1);

    await drain({ maxMs: 20_000, workerId: "a" });
    const sent = tgRecorder().textsTo(5555).length;
    // A late fourth delivery: acknowledged, no new job, nothing sent.
    const late = await deliver();
    expect((await late.json()).duplicate).toBe(true);
    await drain({ maxMs: 20_000, workerId: "b" });
    expect(tgRecorder().textsTo(5555).length).toBe(sent);
    const job = await db.job.findUniqueOrThrow({ where: { idempotencyKey: "tg:777001" } });
    expect(job.status).toBe("DONE");
    expect(job.attempts).toBe(1);
  });
});

describe("Jobs", () => {
  it("runs every job exactly once when two ticks overlap", async () => {
    const b = await makeCafe();
    register("test.count", async (payload) => {
      await sleep(Math.random() * 25);
      await db.note.create({ data: { businessId: b.id, kind: "RULE", text: `run:${String(payload.n)}` } });
      return { n: payload.n };
    });
    for (let n = 0; n < 40; n++) await enqueue({ type: "test.count", key: `count:${n}`, payload: { n }, businessId: b.id });
    // Three overlapping ticks, each claiming batches as fast as it can.
    await Promise.all([runTick({ workerId: "tick-a", maxMs: 30_000 }), runTick({ workerId: "tick-b", maxMs: 30_000 }), runTick({ workerId: "tick-c", maxMs: 30_000 })]);
    const notes = await db.note.findMany({ where: { businessId: b.id } });
    expect(notes).toHaveLength(40);
    expect(new Set(notes.map((n) => n.text)).size).toBe(40);
    const jobs = await db.job.findMany({ where: { type: "test.count" } });
    expect(jobs.every((j) => j.status === "DONE" && j.attempts === 1)).toBe(true);
  });

  it("picks a crashed job up again when its lease expires, and it completes once", async () => {
    const b = await makeCafe();
    register("test.crash", async () => {
      await sendMessage(9100, "Your weekly report is ready.");
      return { ok: true };
    });
    const { job } = await enqueue({ type: "test.crash", key: "crash:1", payload: {}, businessId: b.id });
    const now = new Date();
    const [claimed] = await claimDue(1, "doomed", now, 1_000);
    expect(claimed.id).toBe(job.id);
    // The worker does the side effect, then dies before marking the job done.
    await runWithContext({ jobId: claimed.id, businessId: b.id }, async () => {
      await sendMessage(9100, "Your weekly report is ready.");
    });
    expect(await recoverStuck(new Date())).toHaveLength(0); // the lease still holds
    await sleep(1_200); // ...until it runs out
    expect(await recoverStuck(new Date())).toHaveLength(1);
    await drain({ maxMs: 10_000, workerId: "healthy" });
    // The dead worker wakes up and tries to finish with its old claim: refused (fencing).
    expect(await markDone(claimed, { stale: true })).toBe(false);
    const done = await db.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(done.status).toBe("DONE");
    expect(done.attempts).toBe(2);
    expect(done.result).toEqual({ ok: true });
    // The message went out once: the second run found it in the outbox.
    expect(tgRecorder().textsTo(9100)).toEqual(["Your weekly report is ready."]);
  });

  it("retries with backoff, then dead-letters to the board and the developer", async () => {
    const b = await makeCafe();
    register("test.fail", async () => {
      throw new Error("the platform said no");
    });
    const { job } = await enqueue({ type: "test.fail", key: "fail:1", payload: {}, businessId: b.id, maxAttempts: 2 });
    await drain({ maxMs: 5_000, workerId: "w" });
    const retrying = await db.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(retrying.status).toBe("PENDING");
    expect(retrying.runAt.getTime()).toBeGreaterThan(Date.now() + 10_000); // backed off
    await db.job.update({ where: { id: job.id }, data: { runAt: new Date() } });
    await drain({ maxMs: 5_000, workerId: "w" });
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("FAILED");
    expect(await db.boardItem.count({ where: { businessId: b.id, kind: "TASK_FAILED", dedupeKey: `job-dead:${job.id}` } })).toBe(1);
    expect(await db.alert.count({ where: { kind: "job_failed" } })).toBe(1);
  });
});

describe("Outbox", () => {
  it("never sends the same message twice when a job is retried", async () => {
    await runWithContext({ jobId: "job-1" }, async () => {
      await sendMessage(42, "Your code: K7Q-42");
    });
    // The retry of the same job sends the same thing: it gets the stored message back.
    const again = await runWithContext({ jobId: "job-1" }, async () => sendMessage(42, "Your code: K7Q-42"));
    expect(tgRecorder().textsTo(42)).toEqual(["Your code: K7Q-42"]);
    expect(again.message_id).toBeGreaterThan(0);
    expect(await db.outboxMessage.count({ where: { status: "SENT" } })).toBe(1);
  });

  it("doesn't repeat a call that may have gone through, and records it as uncertain", async () => {
    let calls = 0;
    const call = async () => {
      calls++;
      const e = new Error("socket timed out");
      e.name = "TimeoutError";
      throw e;
    };
    const first = await once("publish:post-9", { kind: "platform.publish", target: "FACEBOOK" }, call);
    const second = await once("publish:post-9", { kind: "platform.publish", target: "FACEBOOK" }, call);
    expect(first.uncertain && second.uncertain).toBe(true);
    expect(calls).toBe(1);
    expect((await db.outboxMessage.findUniqueOrThrow({ where: { key: "publish:post-9" } })).status).toBe("UNCERTAIN");
  });

  it("retries a call the API refused (it can't have gone through)", async () => {
    tgRecorder().failFor = () => new TelegramError("sendMessage", 500, "Internal Server Error");
    await expect(runWithContext({ jobId: "job-2" }, () => sendMessage(43, "Hello"))).rejects.toThrow();
    tgRecorder().failFor = null;
    await runWithContext({ jobId: "job-2" }, () => sendMessage(43, "Hello"));
    expect(tgRecorder().textsTo(43)).toEqual(["Hello"]);
  });
});

describe("Codes", () => {
  it("two staff redeeming the same code at once: exactly one succeeds", async () => {
    const b = await makeCafe({ clockOffsetMinutes: clockAt(addisDate(2027, 1, 4, 15)) });
    const g = await goalFor(b);
    const { campaign } = await activeCampaign(b, g.id);
    const now = addisDate(2027, 1, 5, 10);
    const customer = await upsertCustomer(b, customerUser(3001));
    const claim = await claimCampaign(b, customer, campaign, { offerLinkId: null, platform: "TELEGRAM" }, now);
    if (claim.kind !== "issued") throw new Error(`claim: ${claim.kind}`);
    const staff = await db.member.findFirstOrThrow({ where: { businessId: b.id, role: "STAFF" } });
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => redeemCode(b, staff, claim.code, `tap-${i}`, now)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const refused = results.filter((r) => !r.ok);
    expect(refused).toHaveLength(5);
    expect(refused.every((r) => !r.ok && r.reason === "used" && r.message.includes("Already redeemed at"))).toBe(true);
    expect(await db.redemption.count()).toBe(1);
    expect(await db.stamp.count()).toBe(1);
  });

  it("100 customers claiming at once: no errors and no duplicates; double taps get the same code", async () => {
    const b = await makeCafe({ clockOffsetMinutes: clockAt(addisDate(2027, 1, 4, 15)) });
    const g = await goalFor(b);
    const { campaign } = await activeCampaign(b, g.id, { budgetCents: 10_000_000 });
    const now = addisDate(2027, 1, 5, 10);
    const customers = await Promise.all(Array.from({ length: 100 }, (_, i) => upsertCustomer(b, customerUser(5000 + i))));
    // Each customer taps twice: 200 claims racing on one campaign.
    const results = await Promise.all(customers.flatMap((c) => [claimCampaign(b, c, campaign, { offerLinkId: null, platform: "TELEGRAM" }, now), claimCampaign(b, c, campaign, { offerLinkId: null, platform: "TELEGRAM" }, now)]));
    expect(results.every((r) => r.kind === "issued" || r.kind === "existing")).toBe(true);
    const codes = await db.code.findMany({ where: { campaignId: campaign.id } });
    expect(codes).toHaveLength(100);
    expect(new Set(codes.map((c) => c.code)).size).toBe(100);
    expect(new Set(codes.map((c) => c.customerId)).size).toBe(100);
    // Both taps of a customer got the same code.
    for (let i = 0; i < 100; i++) {
      const pair = results.slice(i * 2, i * 2 + 2) as { code: string }[];
      expect(pair[0].code).toBe(pair[1].code);
    }
  });
});

describe("Approvals", () => {
  it("a double-tapped approval runs the action once", async () => {
    const b = await makeCafe({ clockOffsetMinutes: clockAt(addisDate(2027, 1, 4, 9)) });
    const g = await goalFor(b);
    const input = await offerInput(b, g.id);
    const queued = await gate({ business: b, capability: "create_offer", actor: "manager", input, idempotencyKey: "offer-x", goalId: g.id });
    const id = queued.approvalId!;
    const taps = await Promise.all([decideApproval(id, "approve", { telegramUserId: "1001" }), decideApproval(id, "approve", { telegramUserId: "1001" }), decideApproval(id, "approve", { telegramUserId: "1001" })]);
    expect(taps.filter((t) => t.ok)).toHaveLength(1);
    expect(await db.job.count({ where: { idempotencyKey: `approval-exec:${id}` } })).toBe(1);
    // The execute job and two stray direct calls, all at once.
    await Promise.all([drain({ maxMs: 10_000, workerId: "a" }), executeApproval(id), executeApproval(id)]);
    expect(await db.campaign.count()).toBe(1);
    expect(await db.actionLog.count({ where: { capability: "create_offer", decision: "EXECUTED" } })).toBe(1);
  });

  it("an approval from a replaced plan can never run", async () => {
    const b = await makeCafe({ clockOffsetMinutes: clockAt(addisDate(2027, 1, 4, 9)) });
    const g = await goalFor(b);
    const plan = { hypothesis: "h", workstreams: ["w"], campaigns: [], tasks: [{ id: "t1", agent: "manager" as const, capability: "create_offer", workstream: "w", inputs: {}, dependsOn: [], due: "2027-01-05T09:00", check: null }], checkpoints: [] };
    const v1 = await savePlanVersion({ goal: g, plan: plan as never, status: "PENDING_APPROVAL", trigger: "FIRST", reason: "first", attempt: 1, agentRunId: null });
    await activatePlan(v1.id);
    const task = await db.planTask.findFirstOrThrow({ where: { planId: v1.id } });
    const input = await offerInput(b, g.id);
    const queued = await gate({ business: b, capability: "create_offer", actor: "manager", input, idempotencyKey: "offer-old", goalId: g.id, planTaskId: task.id });
    await decideApproval(queued.approvalId!, "approve", { telegramUserId: "1001" });
    // A new plan replaces v1 before the approved action runs.
    const v2 = await savePlanVersion({ goal: g, plan: plan as never, status: "PENDING_APPROVAL", trigger: "CHECKPOINT", reason: "behind", attempt: 1, agentRunId: null });
    await activatePlan(v2.id);
    // Activating v2 marked the old approval superseded, so it is skipped.
    expect((await db.approval.findUniqueOrThrow({ where: { id: queued.approvalId! } })).status).toBe("SUPERSEDED");
    expect(await executeApproval(queued.approvalId!)).toEqual({ skipped: "SUPERSEDED" });
    // Even if a race left it marked APPROVED, the gate checks the plan itself and refuses.
    await db.approval.update({ where: { id: queued.approvalId! }, data: { status: "APPROVED" } });
    const res = (await executeApproval(queued.approvalId!)) as { decision: string; reason: string };
    expect(res.decision).toBe("REFUSED");
    expect(res.reason).toContain("has been replaced");
    expect((await db.approval.findUniqueOrThrow({ where: { id: queued.approvalId! } })).status).toBe("SUPERSEDED");
    expect(await db.campaign.count()).toBe(0);
  });
});

describe("Approvals racing a replan", () => {
  it("an approved action either runs with its approval standing, or never runs; never both", async () => {
    const outcomes: string[] = [];
    for (let round = 0; round < 8; round++) {
      await resetDb();
      const b = await makeCafe({ clockOffsetMinutes: clockAt(addisDate(2027, 1, 4, 9)) });
      const g = await goalFor(b);
      const plan = { hypothesis: "h", workstreams: ["w"], campaigns: [], tasks: [{ id: "t1", agent: "manager" as const, capability: "create_offer", workstream: "w", inputs: {}, dependsOn: [], due: "2027-01-05T09:00", check: null }], checkpoints: [] };
      const v1 = await savePlanVersion({ goal: g, plan: plan as never, status: "PENDING_APPROVAL", trigger: "FIRST", reason: "first", attempt: 1, agentRunId: null });
      await activatePlan(v1.id);
      const task = await db.planTask.findFirstOrThrow({ where: { planId: v1.id } });
      const queued = await gate({ business: b, capability: "create_offer", actor: "manager", input: await offerInput(b, g.id), idempotencyKey: `offer-race-${round}`, goalId: g.id, planTaskId: task.id });
      await decideApproval(queued.approvalId!, "approve", { telegramUserId: "1001" });
      const v2 = await savePlanVersion({ goal: g, plan: plan as never, status: "PENDING_APPROVAL", trigger: "CHECKPOINT", reason: "behind", attempt: 1, agentRunId: null });
      // The approved action and the new plan's activation, at the same moment.
      await Promise.allSettled([executeApproval(queued.approvalId!), activatePlan(v2.id)]);
      const ap = await db.approval.findUniqueOrThrow({ where: { id: queued.approvalId! } });
      const executed = await db.actionLog.count({ where: { approvalId: ap.id, decision: "EXECUTED" } });
      const campaigns = await db.campaign.count({ where: { goalId: g.id } });
      if (executed) {
        expect(ap.status).toBe("APPROVED");
        expect(ap.executedAt).not.toBeNull();
        expect(campaigns).toBe(1);
      } else {
        expect(ap.status).toBe("SUPERSEDED");
        expect(campaigns).toBe(0);
      }
      outcomes.push(executed ? "ran" : "superseded");
    }
    expect(outcomes).toHaveLength(8);
  });
});

describe("Plans", () => {
  it("two replans at once: one version is written, the other is dropped", async () => {
    const b = await makeCafe();
    const g = await goalFor(b);
    const plan = { hypothesis: "h", workstreams: ["w"], campaigns: [], tasks: [], checkpoints: [] };
    const save = () => savePlanVersion({ goal: g, plan: plan as never, status: "PENDING_APPROVAL", trigger: "CHECKPOINT", reason: "x", attempt: 1, agentRunId: null, expectedLatestVersion: 0 });
    const results = await Promise.allSettled([save(), save(), save()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected" && r.reason instanceof StalePlanError)).toHaveLength(2);
    expect(await db.plan.count({ where: { goalId: g.id } })).toBe(1);
  });
});

describe("Seed", () => {
  it("is idempotent: running it twice changes nothing", async () => {
    const { DEMO_CAFE, createFixture } = await import("../../prisma/fixtures");
    const first = await createFixture(DEMO_CAFE);
    const count = async () => ({
      businesses: await db.business.count(),
      menu: await db.menuItem.count(),
      voice: await db.voiceExample.count(),
      members: await db.member.count(),
      notes: await db.note.count(),
    });
    const before = await count();
    const second = await createFixture(DEMO_CAFE);
    expect(second.created).toBe(false);
    expect(second.business.id).toBe(first.business.id);
    expect(await count()).toEqual(before);
  });
});
