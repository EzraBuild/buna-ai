import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import type { Business, Customer } from "@/generated/prisma/client";
import { CUSTOMER_DATA, deleteCustomerData, exportCustomerData } from "@/lib/customers/privacy";
import { upsertCustomer } from "@/lib/attribution/claim";
import { logMessage, openConversation } from "@/lib/customers/conversations";
import { handleUpdate } from "@/lib/telegram/router";
import { drain } from "@/lib/jobs/runner";
import { hasDb, makeCafe, resetDb, tgRecorder } from "./helpers";
import { activeCampaign, goalFor } from "./integration/fixtures";

const DAY = 24 * 3_600_000;

/** A customer with something in every table that can hold their data. */
async function richCustomer(b: Business, tgId: number, name: string, campaignId: string) {
  const c = await upsertCustomer(b, { id: tgId, first_name: name });
  await db.customer.update({ where: { id: c.id }, data: { birthMonth: 4, marketingConsent: true, consentAt: new Date(), visits: 2 } });
  const staff = await db.member.findFirstOrThrow({ where: { businessId: b.id, role: "STAFF" } });
  const code = await db.code.create({ data: { businessId: b.id, campaignId, customerId: c.id, platform: "TELEGRAM", code: `C${tgId}`, validFrom: new Date(Date.now() - DAY), expiresAt: new Date(Date.now() + DAY), status: "REDEEMED", redeemedAt: new Date() } });
  const red = await db.redemption.create({ data: { businessId: b.id, campaignId, codeId: code.id, customerId: c.id, memberId: staff.id, platform: "TELEGRAM", billCents: 25_000, costCents: 6_000, idempotencyKey: `r-${tgId}` } });
  const card = await db.loyaltyCard.create({ data: { businessId: b.id, customerId: c.id, number: `L-${tgId}`, stamps: 1 } });
  await db.stamp.create({ data: { businessId: b.id, cardId: card.id, redemptionId: red.id, memberId: staff.id, idempotencyKey: `s-${tgId}` } });
  await db.feedback.create({ data: { businessId: b.id, customerId: c.id, redemptionId: red.id, rating: 4, comment: `${name} says the macchiato was lovely` } });
  await db.booking.create({ data: { businessId: b.id, customerId: c.id, name, startsAt: new Date(Date.now() + 3 * DAY), partySize: 3, status: "CONFIRMED" } });
  const past = await db.event.create({ data: { businessId: b.id, title: `Past night ${tgId}`, startsAt: new Date(Date.now() - 7 * DAY), capacity: 20, shortCode: `p${tgId}` } });
  const next = await db.event.create({ data: { businessId: b.id, title: `Next night ${tgId}`, startsAt: new Date(Date.now() + 7 * DAY), capacity: 20, shortCode: `n${tgId}` } });
  await db.rsvp.create({ data: { businessId: b.id, eventId: past.id, customerId: c.id, partySize: 2, status: "CONFIRMED" } });
  await db.rsvp.create({ data: { businessId: b.id, eventId: next.id, customerId: c.id, partySize: 2 } });
  const conv = await openConversation(b, c);
  await logMessage(b, conv.id, "customer", `Hi, it's ${name}. Do you have oat milk?`);
  await logMessage(b, conv.id, "bot", "Yes, we do.");
  await db.chatContext.upsert({ where: { telegramUserId: String(tgId) }, create: { telegramUserId: String(tgId), businessId: b.id, mode: "customer" }, update: { businessId: b.id } });
  const run = await db.agentRun.create({ data: { businessId: b.id, agent: "concierge", purpose: "reply", promptVersion: "v", model: "m", input: { inputs: { customerId: c.id, text: `Hi, it's ${name}` } }, status: "OK" } });
  await db.agentStep.create({ data: { runId: run.id, idx: 0, kind: "prompt", name: "v", data: { prompt: `CUSTOMER_MESSAGE: Hi, it's ${name}` } } });
  await db.llmCache.create({ data: { key: `k-${tgId}`, runId: run.id, model: "m", output: { reply: "Yes" }, expiresAt: new Date(Date.now() + DAY) } });
  await db.job.create({ data: { businessId: b.id, type: "customer.message", idempotencyKey: `cm-${tgId}`, status: "DONE", payload: { businessId: b.id, customerId: c.id, text: `Hi, it's ${name}` } } });
  await db.job.create({ data: { type: "telegram.update", idempotencyKey: `tg-${tgId}`, status: "DONE", payload: { update_id: tgId, message: { message_id: 1, date: 0, chat: { id: tgId, type: "private" }, from: { id: tgId, first_name: name }, text: "hi" } } } });
  await db.outboxMessage.create({ data: { key: `ob-${tgId}`, businessId: b.id, kind: "telegram.send", target: String(tgId), status: "SENT", payload: { text: `Hello ${name}` } } });
  await db.rateLimitBucket.create({ data: { key: `claim:${b.id}:${tgId}`, windowStart: new Date(), count: 1 } });
  return c;
}

async function everythingAbout(c: Customer) {
  const tg = c.telegramUserId;
  const json = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM jobs WHERE payload->>'customerId' = ${c.id} OR payload #>> '{message,from,id}' = ${tg} OR payload #>> '{callback_query,from,id}' = ${tg} OR payload::text LIKE ${'%' + c.firstName + '%'}`;
  const runs = await db.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM agent_runs WHERE input #>> '{inputs,customerId}' = ${c.id}`;
  return {
    customer: await db.customer.count({ where: { id: c.id } }),
    codes: await db.code.count({ where: { customerId: c.id } }),
    redemptions: await db.redemption.count({ where: { customerId: c.id } }),
    cards: await db.loyaltyCard.count({ where: { customerId: c.id } }),
    feedback: await db.feedback.count({ where: { customerId: c.id } }),
    bookings: await db.booking.count({ where: { customerId: c.id } }),
    rsvps: await db.rsvp.count({ where: { customerId: c.id } }),
    conversations: await db.conversation.count({ where: { customerId: c.id } }),
    messagesNamingThem: await db.message.count({ where: { text: { contains: c.firstName! } } }),
    chat: await db.chatContext.count({ where: { telegramUserId: tg } }),
    jobs: json[0].n,
    runs: runs[0].n,
    outbox: await db.outboxMessage.count({ where: { target: tg } }),
    rateLimits: await db.rateLimitBucket.count({ where: { key: { endsWith: `:${tg}` } } }),
  };
}

describe.skipIf(!hasDb)("Customer data: /mydata and /delete", () => {
  beforeEach(async () => {
    await resetDb();
    tgRecorder().clear();
  });

  it("covers every table that can hold a customer's data", () => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const notCustomers = new Set(["Business", "Member"]); // the café, and its owner and staff
    const models = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].filter(([, name, body]) => !notCustomers.has(name) && /\bcustomerId\b|\bCustomer\b|telegramUserId|cardId/.test(body)).map(([, name]) => name);
    for (const m of models) expect(CUSTOMER_DATA[m], `${m} holds customer data: add it to CUSTOMER_DATA and to /delete`).toBeTruthy();
  });

  it("/mydata returns exactly what's stored, as a summary and a file", async () => {
    const b = await makeCafe();
    const { campaign: camp } = await activeCampaign(b, (await goalFor(b)).id);
    const c = await richCustomer(b, 4501, "Selam", camp.id);
    const data = await exportCustomerData(c.id);
    expect(data.profile).toMatchObject({ telegramUserId: "4501", firstName: "Selam", birthMonth: 4, marketingConsent: true, visits: 2 });
    expect(data.codes).toEqual([expect.objectContaining({ code: "C4501", status: "REDEEMED", offer: camp.name })]);
    expect(data.redemptions).toEqual([expect.objectContaining({ bill: "250 birr" })]);
    expect(data.loyaltyCard).toMatchObject({ number: "L-4501", stamps: 1, stampDates: [expect.any(String)] });
    expect(data.bookings).toHaveLength(1);
    expect(data.rsvps.map((r) => r.event).sort()).toEqual(["Next night 4501", "Past night 4501"]);
    expect(data.feedback).toEqual([expect.objectContaining({ rating: 4, comment: "Selam says the macchiato was lovely" })]);
    expect(data.conversations[0].messages.map((m) => m.from)).toEqual(["customer", "bot"]);
    expect(data.chat).toMatchObject({ mode: "customer" });
    expect(data.systemRecords).toEqual({ jobs: 2, modelRuns: 1, sentMessagesLog: 1 });

    await handleUpdate({ update_id: 9101, message: { message_id: 5, date: 0, chat: { id: 4501, type: "private" }, from: { id: 4501, first_name: "Selam" }, text: "/mydata" } });
    await drain({ maxMs: 10_000, workerId: "w" });
    const calls = tgRecorder().calls.filter((x) => String(x.params.chat_id) === "4501");
    expect(calls.some((x) => x.method === "sendMessage" && /Redemptions: 1/.test(String(x.params.text)) && /Messages: 2/.test(String(x.params.text)))).toBe(true);
    expect(calls.some((x) => x.method === "sendDocument" && x.hasFile)).toBe(true);
  });

  it("/delete removes the person everywhere and keeps only anonymous totals", async () => {
    const b = await makeCafe();
    const { campaign: camp } = await activeCampaign(b, (await goalFor(b)).id);
    const selam = await richCustomer(b, 4502, "Selam", camp.id);
    const other = await richCustomer(b, 4503, "Dawit", camp.id);
    const before = { redemptions: await db.redemption.count({ where: { campaignId: camp.id } }), codes: await db.code.count({ where: { campaignId: camp.id } }), ratings: await db.feedback.count({ where: { businessId: b.id } }) };
    const otherBefore = await everythingAbout(other);

    // Through the bot: /delete, then "Yes".
    await handleUpdate({ update_id: 9201, message: { message_id: 6, date: 0, chat: { id: 4502, type: "private" }, from: { id: 4502, first_name: "Selam" }, text: "/delete" } });
    await drain({ maxMs: 10_000, workerId: "w" });
    expect(tgRecorder().textsTo(4502).join(" ")).toMatch(/can't be undone/);
    await handleUpdate({ update_id: 9202, callback_query: { id: "cb-del", from: { id: 4502, first_name: "Selam" }, data: "del:y", message: { message_id: 7, date: 0, chat: { id: 4502, type: "private" } } } });
    await drain({ maxMs: 10_000, workerId: "w" });

    // Nothing about Selam is left (the /delete updates themselves included).
    const after = await everythingAbout(selam);
    expect(after).toEqual({ customer: 0, codes: 0, redemptions: 0, cards: 0, feedback: 0, bookings: 0, rsvps: 0, conversations: 0, messagesNamingThem: 0, chat: 0, jobs: 0, runs: 0, outbox: 0, rateLimits: 0 });
    expect(await db.llmCache.count({ where: { key: "k-4502" } })).toBe(0);
    expect(JSON.stringify(await db.feedback.findMany())).not.toContain("Selam");

    // Anonymous totals stay.
    expect(await db.redemption.count({ where: { campaignId: camp.id } })).toBe(before.redemptions);
    expect(await db.code.count({ where: { campaignId: camp.id } })).toBe(before.codes);
    expect(await db.feedback.count({ where: { businessId: b.id } })).toBe(before.ratings);
    expect(await db.rsvp.count({ where: { event: { title: "Past night 4502" } } })).toBe(1);
    expect(await db.rsvp.count({ where: { event: { title: "Next night 4502" } } })).toBe(0);

    // The owner hears about the cancelled booking; Selam gets a confirmation; Dawit is untouched.
    expect(tgRecorder().textsTo(1001).join(" ")).toMatch(/cancels 1 upcoming booking/);
    expect(tgRecorder().textsTo(4502).join(" ")).toMatch(/deleted/);
    expect(await everythingAbout(other)).toEqual(otherBefore);
  });

  it("deleting twice is harmless", async () => {
    const b = await makeCafe();
    const { campaign: camp } = await activeCampaign(b, (await goalFor(b)).id);
    const c = await richCustomer(b, 4504, "Hana", camp.id);
    expect((await deleteCustomerData(c.id)).deleted).toBe(true);
    expect((await deleteCustomerData(c.id)).deleted).toBe(false);
  });
});
