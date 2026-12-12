import { tenantDb } from "@/lib/tenant";
import { addisParts, MS_DAY } from "@/lib/time";
import { offerWindowSchema } from "@/lib/attribution/offers";
import { committedBudgetCents } from "@/lib/runtime/approvals";
import type { Goal } from "@/generated/prisma/client";

/** Redemptions by weekday (Mon = 0) and Addis hour over the last `days` days of business time. */
export async function redemptionHeatmap(businessId: string, now: Date, days = 28): Promise<{ cells: number[][]; total: number }> {
  const rows = await tenantDb(businessId).redemption.findMany({ where: { businessId, createdAt: { gte: new Date(now.getTime() - days * MS_DAY), lte: now } }, select: { createdAt: true } });
  const cells = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const r of rows) {
    const p = addisParts(r.createdAt);
    cells[(p.weekday + 6) % 7][p.hour]++;
  }
  return { cells, total: rows.length };
}

/** The goal's offer window as heatmap coordinates (Mon = 0). */
export function goalWindow(goal: Goal | null): { days: number[]; start: number; end: number } | null {
  const w = offerWindowSchema.safeParse(goal?.window);
  if (!w.success) return null;
  return { days: w.data.days.map((d) => (d + 6) % 7), start: w.data.startHour, end: w.data.endHour };
}

/** Discount spent and committed against the goal's budget. */
export async function goalBudget(goal: Goal | null): Promise<{ spent: number; committed: number; budget: number } | null> {
  if (!goal?.budgetCents) return null;
  const [agg, committed] = await Promise.all([tenantDb(goal.businessId).redemption.aggregate({ where: { campaign: { goalId: goal.id } }, _sum: { costCents: true } }), committedBudgetCents(goal.id)]);
  return { spent: agg._sum.costCents ?? 0, committed: Math.max(committed, agg._sum.costCents ?? 0), budget: goal.budgetCents };
}

/** Codes claimed and redeemed since the goal started (or ever, with no goal). */
export async function codeTotals(businessId: string, since: Date | null): Promise<{ claimed: number; redeemed: number }> {
  const where = since ? { businessId, issuedAt: { gte: since } } : { businessId };
  const tdb = tenantDb(businessId);
  const [claimed, redeemed] = await Promise.all([tdb.code.count({ where }), tdb.redemption.count({ where: since ? { businessId, createdAt: { gte: since } } : { businessId } })]);
  return { claimed, redeemed };
}
