import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { db } from "@/lib/db";
import { setModelOverride, MAX_SCHEMA_TRIES } from "@/lib/ai/run";
import { enqueue } from "@/lib/jobs/queue";
import { drain } from "@/lib/jobs/runner";
import { upsertCustomer } from "@/lib/attribution/claim";
import { goalFor, makeCafe, resetDb, tgRecorder } from "./fixtures";

/** A model that always answers with JSON that doesn't fit any schema. */
function brokenModel() {
  let calls = 0;
  setModelOverride(
    () =>
      new MockLanguageModelV4({
        doGenerate: async () => {
          calls++;
          return {
            content: [{ type: "text", text: '{"unexpected": true}' }],
            finishReason: { unified: "stop", raw: undefined },
            usage: { inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 5, text: 5, reasoning: undefined } },
            warnings: [],
          };
        },
      }),
  );
  return () => calls;
}

describe("A model that returns the wrong schema", () => {
  beforeEach(async () => {
    await resetDb();
    tgRecorder().clear();
  });
  afterEach(() => setModelOverride(null));

  it("is retried once with the errors, then the job fails visibly: dead letter, owner's board, developer alert", async () => {
    const b = await makeCafe();
    const goal = await db.goal.update({ where: { id: (await goalFor(b)).id }, data: { status: "PLANNING" } });
    const calls = brokenModel();
    const { job } = await enqueue({ type: "manager.plan", key: `plan:${goal.id}`, businessId: b.id, payload: { goalId: goal.id, trigger: "FIRST" } });
    await drain({ maxMs: 20_000, workerId: "w" });

    expect(calls()).toBe(MAX_SCHEMA_TRIES);
    const after = await db.job.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.status).toBe("FAILED"); // dead letter, permanent: no blind retries that spend more tokens
    expect(after.attempts).toBe(1);
    expect(after.lastError).toMatch(/didn't match the required format after 2 tries/);
    const board = await db.boardItem.findFirstOrThrow({ where: { businessId: b.id, kind: "TASK_FAILED" } });
    expect(board.title).toContain("manager.plan");
    expect(await db.alert.count({ where: { kind: "job_failed" } })).toBeGreaterThanOrEqual(1);
    const run = await db.agentRun.findFirstOrThrow({ where: { businessId: b.id }, include: { steps: true } });
    expect(run.status).toBe("ERROR");
    expect(run.steps.filter((s) => s.kind === "validation")).toHaveLength(2);
  });

  it("a customer's question goes to the owner instead of going unanswered", async () => {
    const b = await makeCafe();
    const c = await upsertCustomer(b, { id: 4401, first_name: "Selam" });
    const calls = brokenModel();
    await enqueue({ type: "customer.message", key: "cust-msg:1", businessId: b.id, payload: { businessId: b.id, customerId: c.id, text: "Do you have oat milk?", messageId: 1 } });
    await drain({ maxMs: 20_000, workerId: "w" });

    expect(calls()).toBe(MAX_SCHEMA_TRIES);
    const conv = await db.conversation.findFirstOrThrow({ where: { customerId: c.id } });
    expect(conv.status).toBe("HANDED_OFF");
    expect(tgRecorder().textsTo(4401).length).toBeGreaterThan(0); // the customer is told the owner will reply
    expect(await db.alert.count({ where: { kind: "model_output" } })).toBe(1);
  });
});
