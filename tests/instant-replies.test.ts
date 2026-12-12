import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { acceptUpdate } from "@/lib/jobs/queue";
import { runJobNow } from "@/lib/jobs/runner";
import { setModelOverride } from "@/lib/ai/run";
import { scriptedModel } from "@/lib/ai/scripted";
import { upsertCustomer } from "@/lib/attribution/claim";
import { hasDb, makeCafe, resetDb, tgRecorder } from "./helpers";

describe.skipIf(!hasDb)("Replies don't wait for the scheduler", () => {
  beforeEach(async () => {
    await resetDb();
    tgRecorder().clear();
    setModelOverride(() => scriptedModel());
  });
  afterEach(() => setModelOverride(null));

  it("a customer's message: typing at once, then the Concierge's answer, all in the webhook's run", async () => {
    const b = await makeCafe();
    await upsertCustomer(b, { id: 5001, first_name: "Selam" });
    await db.chatContext.upsert({ where: { telegramUserId: "5001" }, create: { telegramUserId: "5001", businessId: b.id, mode: "customer" }, update: { businessId: b.id, mode: "customer" } });
    const { job } = await acceptUpdate(9901, { update_id: 9901, message: { message_id: 1, date: 0, chat: { id: 5001, type: "private" }, from: { id: 5001, first_name: "Selam" }, text: "What time do you open?" } });
    await runJobNow(job!.id, "webhook"); // what the webhook does right after answering Telegram

    const toCustomer = tgRecorder().calls.filter((c) => String(c.params.chat_id) === "5001");
    expect(toCustomer[0]?.method).toBe("sendChatAction"); // "typing…" first
    expect(tgRecorder().textsTo(5001).join(" ").length).toBeGreaterThan(0); // then the answer
    expect(await db.job.count({ where: { type: "customer.message", status: "PENDING" } })).toBe(0); // nothing left for the tick
  });
});
