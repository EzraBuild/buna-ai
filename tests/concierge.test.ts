import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockLanguageModelV4 } from "ai/test";
import { db } from "@/lib/db";
import { setModelOverride } from "@/lib/ai/run";
import { concierge } from "@/lib/agents/concierge";
import { openConversation } from "@/lib/customers/conversations";
import { upsertCustomer } from "@/lib/attribution/claim";
import { hasDb, makeCafe, resetDb, tgRecorder } from "./helpers";

/** A model that always answers with the given JSON, to test the code checks around it. */
function fixedModel(out: object) {
  return () =>
    new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: "text", text: JSON.stringify(out) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: { inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 10, text: 10, reasoning: undefined } },
        warnings: [],
      }),
    });
}
const base = { language: "en", topic: "menu", unhappy: false, booking: null, birthMonth: null };

describe.skipIf(!hasDb)("Concierge code checks", () => {
  beforeEach(async () => {
    await resetDb();
    tgRecorder().clear();
  });
  afterEach(() => setModelOverride(null));

  it("never sends an answer with a wrong price: the owner gets it instead", async () => {
    const b = await makeCafe();
    const c = await upsertCustomer(b, { id: 555, first_name: "A" });
    const conv = await openConversation(b, c);
    setModelOverride(fixedModel({ ...base, action: "ANSWER", reply: "Macchiato is 45 birr today!" }));
    await concierge(b, c, conv, "How much is a macchiato?");
    expect(tgRecorder().textsTo(555).join(" ")).not.toContain("45 birr");
    expect((await db.conversation.findUniqueOrThrow({ where: { id: conv.id } })).status).toBe("HANDED_OFF");
  });

  it("never invents an offer in an answer", async () => {
    const b = await makeCafe();
    const c = await upsertCustomer(b, { id: 556, first_name: "B" });
    const conv = await openConversation(b, c);
    setModelOverride(fixedModel({ ...base, action: "ANSWER", reply: "Sure! Today everything is 2-for-1 for you." }));
    await concierge(b, c, conv, "Any deals?");
    expect(tgRecorder().textsTo(556).join(" ")).not.toMatch(/2-for-1/);
    expect((await db.conversation.findUniqueOrThrow({ where: { id: conv.id } })).status).toBe("HANDED_OFF");
  });

  it("sends a correct answer", async () => {
    const b = await makeCafe();
    const c = await upsertCustomer(b, { id: 557, first_name: "C" });
    const conv = await openConversation(b, c);
    setModelOverride(fixedModel({ ...base, action: "ANSWER", reply: "Macchiato is 60 birr." }));
    await concierge(b, c, conv, "How much is a macchiato?");
    expect(tgRecorder().textsTo(557)).toEqual(["Macchiato is 60 birr."]);
  });

  it("can't confirm a booking: it only sends a request the owner confirms", async () => {
    const b = await makeCafe();
    const c = await upsertCustomer(b, { id: 558, first_name: "D" });
    const conv = await openConversation(b, c);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    setModelOverride(fixedModel({ ...base, action: "BOOKING", topic: "booking", reply: "Done, you're booked!", booking: { date: tomorrow, time: "12:00", partySize: 4, name: "Sara" } }));
    await concierge(b, c, conv, "Book a table for 4 tomorrow at noon, I'm Sara");
    const booking = await db.booking.findFirst({ where: { customerId: c.id } });
    if (booking) expect(booking.status).toBe("REQUESTED");
    expect(tgRecorder().textsTo(558).join(" ")).not.toContain("Done, you're booked");
  });
});
