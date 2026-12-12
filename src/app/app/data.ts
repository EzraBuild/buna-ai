import { tenantDb } from "@/lib/tenant";
import { addisDayKey, addisParts, addisStartOfDay, MS_DAY, shortDate } from "@/lib/time";
import { inWindow } from "@/lib/analytics/metrics";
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

/**
 * Goal progress per day since the brief was agreed: the cumulative count of redemptions that count
 * toward the goal (its offers, inside its window), exactly as goalProgress counts them.
 */
export async function goalTrend(goal: Goal, now: Date): Promise<{ start: number; deadline: number; points: { t: number; v: number }[] } | null> {
  if (!goal.deadline || !goal.target) return null;
  const from = goal.agreedAt ?? goal.startDate ?? goal.createdAt;
  const startDay = addisStartOfDay(from);
  const w = offerWindowSchema.safeParse(goal.window);
  const reds = await tenantDb(goal.businessId).redemption.findMany({ where: { campaign: { goalId: goal.id }, createdAt: { gte: from } }, select: { createdAt: true } });
  const perDay = new Map<string, number>();
  for (const r of reds) if (!w.success || inWindow(r.createdAt, w.data)) perDay.set(addisDayKey(r.createdAt), (perDay.get(addisDayKey(r.createdAt)) ?? 0) + 1);
  const points: { t: number; v: number }[] = [];
  let total = 0;
  const end = Math.min(addisStartOfDay(now).getTime(), goal.deadline.getTime());
  for (let t = startDay.getTime(); t <= end; t += MS_DAY) {
    total += perDay.get(addisDayKey(new Date(t))) ?? 0;
    points.push({ t, v: total });
  }
  return { start: startDay.getTime(), deadline: addisStartOfDay(goal.deadline).getTime(), points };
}

/** Redemptions per day for the last `days` days (Addis days), oldest first. */
export async function dailyRedemptions(businessId: string, now: Date, days = 14): Promise<{ label: string; t: number; v: number }[]> {
  const today = addisStartOfDay(now).getTime();
  const from = new Date(today - (days - 1) * MS_DAY);
  const reds = await tenantDb(businessId).redemption.findMany({ where: { businessId, createdAt: { gte: from } }, select: { createdAt: true } });
  const perDay = new Map<string, number>();
  for (const r of reds) perDay.set(addisDayKey(r.createdAt), (perDay.get(addisDayKey(r.createdAt)) ?? 0) + 1);
  return Array.from({ length: days }, (_, i) => {
    const t = from.getTime() + i * MS_DAY;
    return { label: shortDate(new Date(t)), t, v: perDay.get(addisDayKey(new Date(t))) ?? 0 };
  });
}
