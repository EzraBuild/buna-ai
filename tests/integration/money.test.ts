import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { gate } from "@/lib/runtime/policy";
import { decideApproval, executeApproval } from "@/lib/runtime/approvals";
import { reserveBudget, releaseCampaign, BudgetExceededError } from "@/lib/runtime/budget";
import { addisDate } from "@/lib/time";
import { clockAt, goalFor, makeCafe, offerInput, resetDb } from "./fixtures";

beforeEach(resetDb);

describe("The discount budget", () => {
  it("concurrent offers against one budget: it never goes negative", async () => {
    const b = await makeCafe({ clockOffsetMinutes: clockAt(addisDate(2027, 1, 4, 9)) });
    const g = await goalFor(b, 4000); // 4,000 birr; each offer asks for 1,200
    const approvals: string[] = [];
    for (let i = 0; i < 8; i++) {
      const q = await gate({ business: b, capability: "create_offer", actor: "manager", input: await offerInput(b, g.id, `c${i}`, 1200), idempotencyKey: `offer-${i}`, goalId: g.id });
      approvals.push(q.approvalId!);
      await decideApproval(q.approvalId!, "approve", { telegramUserId: "1001" });
    }
    // All eight approved offers run at the same moment.
    await Promise.allSettled(approvals.map((id) => executeApproval(id)));
    const goal = await db.goal.findUniqueOrThrow({ where: { id: g.id } });
    const campaigns = await db.campaign.findMany({ where: { goalId: g.id } });
    expect(campaigns).toHaveLength(3); // 3 × 1,200 fits in 4,000; a fourth doesn't
    expect(goal.reservedCents).toBe(360_000);
    expect(goal.reservedCents).toBeLessThanOrEqual(goal.budgetCents!);
  });

  it("reserves with one conditional update, and the database refuses an overdraft", async () => {
    const b = await makeCafe();
    const g = await goalFor(b, 1000);
    const results = await Promise.allSettled(Array.from({ length: 12 }, () => db.$transaction((tx) => reserveBudget(tx, g.id, 30_000))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(results.filter((r) => r.status === "rejected" && r.reason instanceof BudgetExceededError)).toHaveLength(9);
    expect((await db.goal.findUniqueOrThrow({ where: { id: g.id } })).reservedCents).toBe(90_000);
    // Even a raw write past the budget is refused by the CHECK constraint.
    await expect(db.$executeRaw`UPDATE goals SET "reservedCents" = "budgetCents" + 1 WHERE id = ${g.id}`).rejects.toThrow(/goals_reserved_within_budget/);
    await expect(db.$executeRaw`UPDATE goals SET "reservedCents" = -1 WHERE id = ${g.id}`).rejects.toThrow(/goals_reserved_within_budget/);
  });

  it("gives an ended offer's unspent budget back once, after its last code", async () => {
    const b = await makeCafe();
    const g = await goalFor(b, 4000);
    const c = await db.$transaction(async (tx) => {
      await reserveBudget(tx, g.id, 120_000);
      const item = await tx.menuItem.findFirstOrThrow({ where: { businessId: b.id } });
      return tx.campaign.create({ data: { businessId: b.id, goalId: g.id, shortCode: "rel1", name: "x", offerType: "TWO_FOR_ONE", offer: { type: "TWO_FOR_ONE", itemId: item.id }, window: {}, startsAt: addisDate(2027, 1, 1), endsAt: addisDate(2027, 1, 2), budgetCents: 120_000, unitCostCents: 6000, status: "ENDED" } });
    });
    const staff = await db.member.findFirstOrThrow({ where: { businessId: b.id, role: "STAFF" } });
    await db.redemption.create({ data: { businessId: b.id, campaignId: c.id, memberId: staff.id, platform: "TELEGRAM", costCents: 6000, idempotencyKey: "r1" } });
    const now = addisDate(2027, 1, 3);
    const [a, second] = await Promise.all([releaseCampaign(c.id, now), releaseCampaign(c.id, now)]);
    expect(a + second).toBe(114_000);
    expect((await db.goal.findUniqueOrThrow({ where: { id: g.id } })).reservedCents).toBe(6000);
  });
});
