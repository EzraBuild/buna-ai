import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { db } from "@/lib/db";
import { log, setLogSink, type LogLine } from "@/lib/log";
import { annotateContext, runWithContext } from "@/lib/context";
import { percentile, jobMetrics, sloReport, checkReliability } from "@/lib/metrics";
import { enqueue } from "@/lib/jobs/queue";
import { drain } from "@/lib/jobs/runner";
import { runAgent, setModelOverride } from "@/lib/ai/run";
import { addisDate, businessNow } from "@/lib/time";
import { hasDb, makeCafe, resetDb } from "./helpers";

// Run after() callbacks right away (outside Next there is no request scope).
const pending: Promise<unknown>[] = [];
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: (fn: () => unknown) => void pending.push(Promise.resolve().then(fn)) }));
const { POST: webhook } = await import("@/app/api/telegram/webhook/route");
const { GET: health } = await import("@/app/api/health/route");

let lines: LogLine[] = [];
beforeEach(() => {
  lines = [];
  process.env.LOG_LEVEL = "info";
  setLogSink((l) => lines.push(l));
});
afterEach(() => {
  process.env.LOG_LEVEL = "warn";
  setLogSink(null);
});

describe("Structured logs", () => {
  it("are JSON lines with the correlation ids of the request or job, and never print secrets", async () => {
    await runWithContext({ requestId: "req-1", jobId: "job-1", jobType: "manager.plan", businessId: "biz-1" }, async () => {
      annotateContext({ goalId: "goal-1", planVersion: 3 });
      log.info("plan.saved", { tasks: 12, accessToken: "EAAB-secret", nested: { authorization: "Bearer x" }, bot_token: "123:abc", inputTokens: 900 });
      log.error("plan.failed", { error: new Error("boom") });
    });
    expect(lines[0]).toMatchObject({ level: "info", event: "plan.saved", requestId: "req-1", jobId: "job-1", jobType: "manager.plan", businessId: "biz-1", goalId: "goal-1", planVersion: 3, tasks: 12, accessToken: "[redacted]", nested: { authorization: "[redacted]" }, bot_token: "[redacted]", inputTokens: 900 });
    expect(JSON.stringify(lines)).not.toContain("EAAB-secret");
    expect(lines[1].error).toMatchObject({ name: "Error", message: "boom" });
    expect(typeof lines[0].ts).toBe("string");
  });

  it("percentiles use the nearest rank", () => {
    expect(percentile([], 95)).toBeNull();
    expect(percentile([5], 95)).toBe(5);
    expect(percentile(Array.from({ length: 100 }, (_, i) => i + 1), 95)).toBe(95);
    expect(percentile([10, 20, 30, 40], 50)).toBe(20);
  });
});

describe.skipIf(!hasDb)("Traces, metrics and health", () => {
  beforeEach(async () => {
    await resetDb();
    pending.length = 0;
  });
  afterEach(() => setModelOverride(null));

  it("records each job's run time and queue delay, logs its outcome, and links agent runs to it", async () => {
    setModelOverride(
      () =>
        new MockLanguageModelV4({
          doGenerate: async () => ({ content: [{ type: "text", text: '{"answer":"ok"}' }], finishReason: { unified: "stop", raw: undefined }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } }, warnings: [] }),
        }),
    );
    const b = await makeCafe();
    // A job whose handler calls an agent: use a scratch handler through the runner's real path.
    const { HANDLERS } = await import("@/lib/jobs/handlers");
    (HANDLERS as Record<string, unknown>)["test.agent"] = async () => async () => (await runAgent({ agent: "analyst", purpose: "t", promptVersion: "t@v1", system: "s", prompt: "p", schema: z.object({ answer: z.string() }), businessId: b.id, goalId: "goal-9", planVersion: 2 })).runId;
    const { job } = await enqueue({ type: "test.agent", key: "obs-1", businessId: b.id, payload: {}, runAt: new Date(Date.now() - 2_000) });
    await drain({ maxMs: 10_000, workerId: "w" });
    const done = await db.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(done.status).toBe("DONE");
    expect(done.durationMs).toBeGreaterThanOrEqual(0);
    expect(done.queueDelayMs).toBeGreaterThanOrEqual(2_000);
    const run = await db.agentRun.findUniqueOrThrow({ where: { id: String(done.result) } });
    expect(run.jobId).toBe(job.id);
    const agentLine = lines.find((l) => l.event === "agent.run")!;
    expect(agentLine).toMatchObject({ jobId: job.id, jobType: "test.agent", businessId: b.id, goalId: "goal-9", planVersion: 2, promptVersion: "t@v1" });
    expect(lines.find((l) => l.event === "job.done")).toMatchObject({ jobId: job.id, attempt: 1 });
    delete (HANDLERS as Record<string, unknown>)["test.agent"];
  });

  it("job metrics: counts, failure rate and p95 by type", async () => {
    const now = new Date();
    const mk = (i: number, status: "DONE" | "FAILED", durationMs: number, type = "post.publish") => db.job.create({ data: { type, payload: {}, idempotencyKey: `m${i}`, status, durationMs, queueDelayMs: i * 10, finishedAt: now } });
    for (let i = 1; i <= 19; i++) await mk(i, "DONE", i * 100);
    await mk(20, "FAILED", 5000);
    const m = await jobMetrics(new Date(now.getTime() - 60_000));
    expect(m).toMatchObject({ finished: 20, done: 19, failed: 1, failureRate: 0.05, p95Ms: 1900, p95QueueDelayMs: 190 });
    expect(m.byType["post.publish"]).toMatchObject({ done: 19, failed: 1 });
  });

  it("the webhook records its response time for the SLO and answers with a request id", async () => {
    const res = await webhook(new Request("http://x", { method: "POST", headers: { "x-telegram-bot-api-secret-token": "test-webhook-secret" }, body: JSON.stringify({ update_id: 777, message: { message_id: 1, date: 0, chat: { id: 5, type: "private" }, from: { id: 5, first_name: "A" }, text: "hi" } }) }));
    await Promise.all(pending);
    expect(res.headers.get("x-request-id")).toBeTruthy();
    const row = await db.processedUpdate.findUniqueOrThrow({ where: { updateId: BigInt(777) } });
    expect(row.durationMs).not.toBeNull();
    expect(row.ok).toBe(true);
    expect(lines.find((l) => l.event === "webhook.accepted")).toMatchObject({ requestId: res.headers.get("x-request-id"), updateId: 777 });
  });

  it("computes the three SLOs and alerts when one is missed", async () => {
    const b = await makeCafe();
    const now = businessNow(b);
    const post = (i: number, lateMin: number | null, status: "PUBLISHED" | "APPROVED" | "KIT") => {
      const scheduledAt = new Date(now.getTime() - (i + 1) * 3_600_000);
      return db.post.create({ data: { businessId: b.id, groupId: `g${i}`, platform: "TELEGRAM", postType: "NEW_ITEM", timeSlot: "MORNING", caption: "x", menuItemIds: [], scheduledAt, status, publishedAt: lateMin === null ? null : new Date(scheduledAt.getTime() + lateMin * 60_000) } });
    };
    for (let i = 0; i < 9; i++) await post(i, 1, "PUBLISHED");
    await post(9, 30, "PUBLISHED"); // 30 minutes late
    await post(10, null, "KIT"); // the owner posts kits by hand: not counted
    for (let i = 0; i < 20; i++) await db.processedUpdate.create({ data: { updateId: BigInt(1000 + i), durationMs: i < 19 ? 120 : 1500 } });
    for (let i = 0; i < 10; i++) await db.job.create({ data: { type: "telegram.update", payload: {}, idempotencyKey: `u${i}`, status: "DONE", finishedAt: new Date() } });

    const slos = Object.fromEntries((await sloReport()).map((s) => [s.key, s]));
    expect(slos.posts_on_time).toMatchObject({ samples: 10, actual: "90.0%", met: false });
    expect(slos.webhook_p95).toMatchObject({ samples: 20, actual: "p95 120 ms", met: true });
    expect(slos.claim_redeem_available).toMatchObject({ samples: 10, met: true });

    const r = await checkReliability();
    expect(r.missed).toEqual(["posts_on_time"]);
    expect(await db.alert.count({ where: { kind: "slo_missed" } })).toBe(1);
    expect((await checkReliability()).checked).toBe(false); // once an hour
  });

  it("alerts on a spike in webhook errors", async () => {
    for (let i = 0; i < 6; i++) await db.job.create({ data: { type: "telegram.update", payload: {}, idempotencyKey: `f${i}`, status: "FAILED", finishedAt: new Date() } });
    for (let i = 0; i < 4; i++) await db.job.create({ data: { type: "telegram.update", payload: {}, idempotencyKey: `d${i}`, status: "DONE", finishedAt: new Date() } });
    await checkReliability();
    expect(await db.alert.count({ where: { kind: "webhook_errors" } })).toBe(1);
  });

  it("/api/health: a public status, and details with the secret", async () => {
    const pub = await health(new Request("http://x/api/health"));
    expect(pub.status).toBe(200);
    expect(await pub.json()).toMatchObject({ status: "degraded" }); // the scheduler has never run here
    await db.heartbeat.create({ data: { name: "tick", at: new Date() } });
    expect(await (await health(new Request("http://x/api/health"))).json()).toMatchObject({ status: "ok" });
    expect(Object.keys(await (await health(new Request("http://x/api/health"))).json())).toEqual(["status", "time"]);

    await db.job.create({ data: { type: "post.publish", payload: {}, idempotencyKey: "late", status: "PENDING", runAt: addisDate(2020, 1, 1) } });
    await db.circuitBreaker.create({ data: { name: "platform:meta", failures: 5, openUntil: new Date(Date.now() + 600_000) } });
    const detail = await (await health(new Request("http://x/api/health", { headers: { authorization: "Bearer test-tick-secret" } }))).json();
    expect(detail.status).toBe("degraded");
    expect(detail.checks.queue.overdue).toBe(1);
    expect(detail.checks.breakers[0].name).toBe("platform:meta");
    expect(detail.slos).toHaveLength(3);
    expect(detail.problems.join(" ")).toMatch(/overdue.*platform:meta circuit is open/);
  });
});
