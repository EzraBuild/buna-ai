import { db } from "@/lib/db";
import type { Business, Goal } from "@/generated/prisma/client";
import { offerWindowSchema, type OfferWindow } from "@/lib/attribution/offers";
import { addisParts, businessNow, MS_DAY, addisStartOfDay } from "@/lib/time";
import { forecast, type Forecast } from "@/lib/analytics/forecast";
import { countWindowDays } from "@/lib/goals/feasibility";

/**
 * Funnels (opens -> claims -> redemptions -> revenue vs discount cost) per post and per platform,
 * and the goal's progress and forecast. Owners care about customers, not likes.
 */

export function inWindow(d: Date, w: OfferWindow): boolean {
  const p = addisParts(d);
  return w.days.includes(p.weekday) && p.hour >= w.startHour && (p.hour < w.endHour || (p.hour === w.endHour && p.minute <= 15));
}

export async function goalProgress(goal: Goal): Promise<number> {
  const w = offerWindowSchema.safeParse(goal.window);
  const from = goal.agreedAt ?? goal.startDate ?? goal.createdAt;
  const redemptions = await db.redemption.findMany({ where: { campaign: { goalId: goal.id }, createdAt: { gte: from } }, select: { createdAt: true } });
  return w.success ? redemptions.filter((r) => inWindow(r.createdAt, w.data)).length : redemptions.length;
}

export async function computeForecast(business: Business, goal: Goal): Promise<Forecast | null> {
  if (!goal.target || !goal.deadline) return null;
  const w = (offerWindowSchema.safeParse(goal.window).data ?? { days: [0, 1, 2, 3, 4, 5, 6], startHour: 0, endHour: 23 }) as OfferWindow;
  const now = businessNow(business);
  const start = addisStartOfDay(goal.agreedAt ?? goal.startDate ?? goal.createdAt);
  const weekday = (d: Date) => addisParts(d).weekday;
  // Elapsed window days: days whose window has ended (today counts once its window is over).
  const todayEnded = addisParts(now).hour >= w.endHour;
  const elapsed = countWindowDays(start, new Date(addisStartOfDay(now).getTime() - (todayEnded ? 0 : MS_DAY)), w.days, weekday);
  const total = countWindowDays(start, goal.deadline, w.days, weekday);
  const remaining = Math.max(0, total - elapsed);
  const progress = await goalProgress(goal);
  // The prior comes from the plan's checkpoints: the redemptions it expected per window day.
  const plan = await db.plan.findFirst({ where: { goalId: goal.id, status: "ACTIVE" }, orderBy: { version: "desc" } });
  const cps = plan ? await db.checkpoint.findMany({ where: { planId: plan.id }, orderBy: { date: "desc" }, take: 1 }) : [];
  let priorRate = goal.target / Math.max(1, total);
  if (cps[0]) {
    const cpDays = countWindowDays(start, cps[0].date, w.days, weekday);
    if (cpDays > 0) priorRate = cps[0].expectedRedemptions / cpDays;
  }
  return forecast({ target: goal.target, progress, elapsedDays: elapsed, remainingDays: remaining, priorRate });
}

export type Funnel = { opens: number; claims: number; redemptions: number; revenueCents: number; discountCents: number };

const empty = (): Funnel => ({ opens: 0, claims: 0, redemptions: 0, revenueCents: 0, discountCents: 0 });

/** Funnel per platform over a period (or all time). */
export async function platformFunnels(business: Business, since?: Date): Promise<Record<string, Funnel>> {
  const out: Record<string, Funnel> = { FACEBOOK: empty(), INSTAGRAM: empty(), TIKTOK: empty(), TELEGRAM: empty() };
  const links = await db.offerLink.findMany({ where: { businessId: business.id } });
  for (const l of links) out[l.platform].opens += l.opens;
  const codes = await db.code.groupBy({ by: ["platform"], where: { businessId: business.id, ...(since ? { issuedAt: { gte: since } } : {}) }, _count: true });
  for (const c of codes) out[c.platform].claims += c._count;
  const reds = await db.redemption.findMany({ where: { businessId: business.id, ...(since ? { createdAt: { gte: since } } : {}) } });
  for (const r of reds) {
    out[r.platform].redemptions++;
    out[r.platform].revenueCents += r.billCents ?? business.avgSpendCents;
    out[r.platform].discountCents += r.costCents;
  }
  return out;
}

/**
 * Funnel per post. Telegram posts have their own links. On Facebook, Instagram and TikTok a
 * campaign's link is shared by its posts, so each code is credited to the latest post on that
 * platform for that campaign published before the code was claimed (link opens, which aren't
 * time-stamped, are split evenly). A code is never counted for more than one post.
 */
export async function postFunnels(business: Business, postIds?: string[]): Promise<Map<string, Funnel>> {
  const all = await db.post.findMany({ where: { businessId: business.id, status: "PUBLISHED" }, orderBy: { publishedAt: "asc" } });
  const wanted = new Set(postIds ?? all.map((p) => p.id));
  const out = new Map<string, Funnel>();
  for (const p of all) if (wanted.has(p.id)) out.set(p.id, empty());
  const links = await db.offerLink.findMany({ where: { businessId: business.id }, include: { codes: { include: { redemption: true } } } });
  const add = (id: string, f: Partial<Funnel>) => {
    const cur = out.get(id);
    if (!cur) return;
    cur.opens += f.opens ?? 0;
    cur.claims += f.claims ?? 0;
    cur.redemptions += f.redemptions ?? 0;
    cur.revenueCents += f.revenueCents ?? 0;
    cur.discountCents += f.discountCents ?? 0;
  };
  for (const l of links) {
    const candidates = l.postId ? all.filter((p) => p.id === l.postId) : all.filter((p) => p.campaignId === l.campaignId && p.platform === l.platform);
    if (candidates.length === 0) continue;
    for (const p of candidates) add(p.id, { opens: l.opens / candidates.length });
    for (const c of l.codes) {
      const credited = l.postId ? candidates[0] : [...candidates].reverse().find((p) => p.publishedAt && p.publishedAt <= c.issuedAt) ?? candidates[0];
      const r = c.redemption;
      add(credited.id, { claims: 1, redemptions: r ? 1 : 0, revenueCents: r ? (r.billCents ?? business.avgSpendCents) : 0, discountCents: r ? r.costCents : 0 });
    }
  }
  return out;
}

export async function campaignEconomics(business: Business, goalId?: string) {
  const campaigns = await db.campaign.findMany({ where: { businessId: business.id, ...(goalId ? { goalId } : {}) }, include: { redemptions: true, codes: true }, orderBy: { startsAt: "desc" } });
  return campaigns.map((c) => {
    const revenue = c.redemptions.reduce((s, r) => s + (r.billCents ?? business.avgSpendCents), 0);
    const discount = c.redemptions.reduce((s, r) => s + r.costCents, 0);
    return { id: c.id, name: c.name, offerText: c.offerText, status: c.status, claims: c.codes.length, redemptions: c.redemptions.length, revenueCents: revenue, discountCents: discount, budgetCents: c.budgetCents, roi: discount > 0 ? revenue / discount : null };
  });
}

/** Lift from holdout days: customers on offer days minus customers on days with no offer posts. */
export async function holdoutLift(business: Business): Promise<{ offerDayAvg: number; holdoutDayAvg: number; lift: number; holdoutDays: number } | null> {
  const stats = await db.dailyStat.findMany({ where: { businessId: business.id, customers: { not: null } } });
  const hold = stats.filter((s) => s.holdoutDay);
  const offer = stats.filter((s) => !s.holdoutDay);
  if (hold.length < 2 || offer.length < 5) return null;
  const avg = (xs: typeof stats) => xs.reduce((s, x) => s + (x.customers ?? 0), 0) / xs.length;
  return { offerDayAvg: avg(offer), holdoutDayAvg: avg(hold), lift: avg(offer) - avg(hold), holdoutDays: hold.length };
}
