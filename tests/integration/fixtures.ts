import { db } from "@/lib/db";
import { addisDate } from "@/lib/time";
import type { Business } from "@/generated/prisma/client";
export { makeCafe, resetDb, tgRecorder } from "../helpers";

export const clockAt = (at: Date) => Math.round((at.getTime() - Date.now()) / 60_000);

export async function goalFor(b: Business, budgetBirr = 4000) {
  return db.goal.create({
    data: { businessId: b.id, jobText: "More afternoon customers", status: "ACTIVE", hiringStep: "DONE", target: 100, budgetCents: budgetBirr * 100, deadline: addisDate(2027, 3, 1), window: { days: [1, 2, 3, 4, 5], startHour: 14, endHour: 17 }, agreedAt: addisDate(2027, 1, 1) },
  });
}

export async function activeCampaign(b: Business, goalId: string, opts: { budgetCents?: number; unitCostCents?: number } = {}) {
  const item = await db.menuItem.findFirstOrThrow({ where: { businessId: b.id, name: "Macchiato" } });
  const c = await db.campaign.create({
    data: {
      businessId: b.id,
      goalId,
      shortCode: `s${Math.random().toString(36).slice(2, 8)}`,
      name: "Macchiato afternoons",
      offerType: "TWO_FOR_ONE",
      offer: { type: "TWO_FOR_ONE", itemId: item.id },
      offerText: "2-for-1 Macchiato",
      window: { days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 23 },
      startsAt: addisDate(2026, 1, 1),
      endsAt: addisDate(2030, 1, 1),
      budgetCents: opts.budgetCents ?? 600_000,
      unitCostCents: opts.unitCostCents ?? 6000,
      maxRedemptions: 1000,
      status: "ACTIVE",
    },
  });
  const link = await db.offerLink.create({ data: { businessId: b.id, campaignId: c.id, platform: "TELEGRAM", startParam: `tg_${c.shortCode}` } });
  return { campaign: c, link, item };
}

export async function offerInput(b: Business, goalId: string, key = "c1", budgetBirr = 1200) {
  const item = await db.menuItem.findFirstOrThrow({ where: { businessId: b.id, name: "Macchiato" } });
  return {
    goalId,
    planId: null,
    campaign: { key, name: "Macchiato afternoons", workstream: "afternoon offers", offer: { type: "TWO_FOR_ONE" as const, itemId: item.id }, window: { days: [1, 2, 3], startHour: 15, endHour: 17 }, startDate: "2027-01-05", endDate: "2027-01-20", budgetBirr, platforms: ["TELEGRAM" as const] },
    why: "Afternoons are slow",
  };
}

export const customerUser = (id: number) => ({ id, first_name: `C${id}`, language_code: "en" });
