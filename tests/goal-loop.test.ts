import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { setModelOverride } from "@/lib/ai/run";
import { scriptedModel } from "@/lib/ai/scripted";
import { handleUpdate } from "@/lib/telegram/router";
import { drain } from "@/lib/jobs/runner";
import { scheduleDuties } from "@/lib/runtime/duties";
import { addisDate } from "@/lib/time";
import { hasDb, makeCafe, resetDb, tgRecorder } from "./helpers";

let updateId = 1000;
const owner = 1001;
const text = (from: number, t: string) => handleUpdate({ update_id: ++updateId, message: { message_id: updateId, date: 0, chat: { id: from, type: "private" }, from: { id: from, first_name: from === owner ? "Owner" : "Abebe" }, text: t } });
const tap = (from: number, data: string) => handleUpdate({ update_id: ++updateId, callback_query: { id: String(updateId), from: { id: from }, data, message: { message_id: 1, date: 0, chat: { id: from, type: "private" } } } });
const run = () => drain({ maxMs: 30_000, workerId: "test" });

/** Put the café's clock on a Monday morning in Jan 2027 (Addis time). */
async function setClock(businessId: string, at: Date) {
  const offset = Math.round((at.getTime() - Date.now()) / 60_000);
  await db.business.update({ where: { id: businessId }, data: { clockOffsetMinutes: offset } });
}

describe.skipIf(!hasDb)("the goal loop, end to end (scripted model)", () => {
  beforeAll(() => setModelOverride(() => scriptedModel()));
  afterAll(() => setModelOverride(null));
  beforeEach(async () => {
    await resetDb();
    tgRecorder().clear();
  });

  it("hires Buna, agrees a measure, pushes back honestly, plans, and needs the owner's OK for the plan and the offer", async () => {
    const cafe = await makeCafe();
    await setClock(cafe.id, addisDate(2027, 1, 4, 9, 0));
    await db.business.update({ where: { id: cafe.id }, data: { telegramChannelId: "-100777", telegramChannelTitle: "Test channel", setupCompletedAt: new Date() } });
    await db.platformAccount.create({ data: { businessId: cafe.id, platform: "TELEGRAM", status: "CONNECTED", externalId: "-100777", followers: 900, connectedAt: new Date() } });

    // 1. The job.
    await text(owner, "My afternoons are empty. I want more people in between 2 and 5.");
    await run();
    let goal = await db.goal.findFirstOrThrow({ where: { businessId: cafe.id } });
    expect(goal.status).toBe("HIRING");
    expect(goal.window).toEqual({ days: [1, 2, 3, 4, 5], startHour: 14, endHour: 17 });

    // 2. The why.
    await text(owner, "Rent went up and my staff are idle after lunch. Never discount injera firfir.");
    await run();
    goal = await db.goal.findFirstOrThrow({ where: { id: goal.id } });
    expect(goal.hiringStep).toBe("MEASURE");
    expect(goal.measureText).toContain("counted by redeemed codes");
    const neverIds = (goal.constraints as { neverDiscountItemIds: string[] }).neverDiscountItemIds;
    const firfir = await db.menuItem.findFirstOrThrow({ where: { businessId: cafe.id, name: "Injera firfir" } });
    expect(neverIds).toContain(firfir.id);

    // 3. The measure, agreed with a tap.
    await tap(owner, `goal:${goal.id}:agree`);
    await run();
    goal = await db.goal.findFirstOrThrow({ where: { id: goal.id } });
    expect(goal.hiringStep).toBe("BASELINE");

    // 4. The baseline: 150 by the deadline is out of reach for 20 customers a day and this budget.
    await text(owner, "About 20 customers on a normal afternoon");
    await run();
    goal = await db.goal.findFirstOrThrow({ where: { id: goal.id } });
    const baselineMsg = tgRecorder().textsTo(owner).find((t) => /out of reach|within reach/.test(t)) ?? "";
    expect(goal.feasibility).toBeTruthy();
    expect(baselineMsg).toMatch(/out of reach|within reach/);
    if (goal.status === "HIRING") {
      expect(baselineMsg).toContain("I can commit to");
      await tap(owner, `goal:${goal.id}:range`);
      await run();
    }

    // 5. The plan: written, validated, and waiting for the owner (the first plan always is).
    goal = await db.goal.findFirstOrThrow({ where: { id: goal.id } });
    expect(goal.status).toBe("PLANNING");
    const plan = await db.plan.findFirstOrThrow({ where: { goalId: goal.id } });
    expect(plan.status).toBe("PENDING_APPROVAL");
    const planApproval = await db.approval.findFirstOrThrow({ where: { businessId: cafe.id, capability: "activate_first_plan" } });
    expect(planApproval.status).toBe("PENDING");
    expect(tgRecorder().textsTo(owner).some((t) => t.startsWith("Buna needs your OK"))).toBe(true);

    // Nothing runs before the owner says yes.
    await scheduleDuties(cafe);
    await run();
    expect(await db.campaign.count()).toBe(0);
    expect(await db.planTask.count({ where: { status: { not: "PENDING" } } })).toBe(0);

    // Owner approves the plan.
    await tap(owner, `ap:${planApproval.id}:y`);
    await run();
    expect((await db.plan.findUniqueOrThrow({ where: { id: plan.id } })).status).toBe("ACTIVE");
    expect((await db.goal.findUniqueOrThrow({ where: { id: goal.id } })).status).toBe("ACTIVE");

    // The executor queues the create_offer task, which needs its own OK (a new discount).
    await scheduleDuties(await db.business.findUniqueOrThrow({ where: { id: cafe.id } }));
    await run();
    const offerApproval = await db.approval.findFirstOrThrow({ where: { businessId: cafe.id, capability: "create_offer" } });
    expect(offerApproval.status).toBe("PENDING");
    expect(offerApproval.tier).toBe("IMPORTANT");
    expect(await db.campaign.count()).toBe(0);

    await tap(owner, `ap:${offerApproval.id}:y`);
    await run();
    const campaign = await db.campaign.findFirstOrThrow({ where: { businessId: cafe.id } });
    expect(campaign.status).toBe("ACTIVE");
    expect(campaign.offerText).toBeTruthy();
    // The campaign never discounts the never-discount item and fits the goal's budget.
    expect((campaign.offer as { itemId: string }).itemId).not.toBe(firfir.id);
    expect(campaign.budgetCents).toBeLessThanOrEqual((await db.goal.findUniqueOrThrow({ where: { id: goal.id } })).budgetCents!);

    // Content: the Copywriter and Designer draft the first offer post ahead of time; at level 1 the owner reviews it.
    let b = await db.business.findUniqueOrThrow({ where: { id: cafe.id } });
    await scheduleDuties(b);
    await run();
    const drafts = await db.post.findMany({ where: { businessId: cafe.id }, orderBy: { scheduledAt: "asc" } });
    expect(drafts.length).toBeGreaterThan(0);
    const first = drafts[0];
    expect(first.status).toBe("PENDING_APPROVAL");
    // Prices and the offer in the caption were written by code, never by the model.
    expect(first.caption).toContain(campaign.offerText!);
    expect(first.caption).not.toContain("{");

    // Owner approves the post; at its time it publishes to the Telegram channel with a tracked button.
    await tap(owner, `post:${first.groupId}:a`);
    await run();
    expect((await db.post.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("APPROVED");
    await setClock(cafe.id, new Date(first.scheduledAt.getTime() + 60_000));
    b = await db.business.findUniqueOrThrow({ where: { id: cafe.id } });
    await scheduleDuties(b);
    await run();
    const published = await db.post.findUniqueOrThrow({ where: { id: first.id } });
    expect(published.status).toBe("PUBLISHED");
    const photo = tgRecorder().calls.find((c) => c.method === "sendPhoto" && String(c.params.chat_id) === "-100777");
    expect(photo).toBeTruthy();
    const link = await db.offerLink.findFirstOrThrow({ where: { postId: first.id } });

    // A customer taps the post's button, claims a code; staff redeem it once.
    await text(5551, `/start ${link.startParam}`);
    const code = await db.code.findFirstOrThrow({ where: { campaignId: campaign.id } });
    expect(tgRecorder().textsTo(5551)[0]).toContain(code.code);
    await setClock(cafe.id, new Date(code.validFrom.getTime() + 30 * 60_000));
    await text(2001, code.code);
    expect(tgRecorder().textsTo(2001).at(-1)).toContain("Valid");
    await text(2001, code.code);
    expect(tgRecorder().textsTo(2001).at(-1)).toContain("Already redeemed");
    expect(await db.redemption.count({ where: { campaignId: campaign.id } })).toBe(1);
  });
});
