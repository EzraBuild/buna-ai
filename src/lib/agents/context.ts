import { db } from "@/lib/db";
import type { Business } from "@/generated/prisma/client";
import { addisParts, addDays, addisDayKey, businessNow, weekdayName, dbDate } from "@/lib/time";
import { ethiopianLabel } from "@/lib/calendar/ethiopian";
import { evaluateOffer, type MenuLike } from "@/lib/attribution/offers";

/**
 * Memory, scoped per agent: each agent gets only the part it needs (DESIGN.md "Memory").
 * Prompts carry a CONTEXT_JSON block: structured data the model must stay within.
 */

export async function menuContext(businessId: string) {
  const items = await db.menuItem.findMany({ where: { businessId }, orderBy: [{ category: "asc" }, { name: "asc" }] });
  return items.map((m) => ({
    id: m.id,
    name: m.name,
    nameAm: m.nameAm,
    category: m.category,
    priceBirr: m.priceCents / 100,
    costFloorBirr: m.costFloorCents / 100,
    fastingFriendly: m.fastingFriendly,
    available: m.available,
    neverDiscount: m.neverDiscount,
    pinned: m.pinned,
  }));
}

export async function rulesAndNotes(businessId: string) {
  const notes = await db.note.findMany({ where: { businessId, active: true }, orderBy: { createdAt: "desc" }, take: 20 });
  return {
    rules: notes.filter((n) => n.kind === "RULE").map((n) => n.text),
    notes: notes.filter((n) => n.kind === "NOTE").map((n) => ({ text: n.text, at: n.createdAt.toISOString().slice(0, 10) })),
  };
}

export async function platformsContext(businessId: string) {
  const accounts = await db.platformAccount.findMany({ where: { businessId } });
  const status = (p: string) => accounts.find((a) => a.platform === p);
  return (["TELEGRAM", "FACEBOOK", "INSTAGRAM", "TIKTOK"] as const).map((p) => ({
    platform: p,
    status: status(p)?.status ?? "DISCONNECTED",
    followers: status(p)?.followers ?? null,
    publishes: status(p)?.status === "CONNECTED" ? "api" : status(p)?.status === "KIT_ONLY" ? "kit" : "none",
  }));
}

export async function calendarContext(business: Business, days = 21) {
  const now = businessNow(business);
  const start = dbDate(addisDayKey(now));
  const end = dbDate(addisDayKey(addDays(now, days)));
  const rows = await db.calendarDay.findMany({
    where: { date: { gte: start, lte: end }, OR: [{ businessId: null }, { businessId: business.id }] },
    orderBy: { date: "asc" },
  });
  const byDay = new Map<string, { fasting: boolean; holidays: string[]; ramadan: boolean; names: string[] }>();
  for (const r of rows) {
    const k = r.date.toISOString().slice(0, 10);
    const e = byDay.get(k) ?? { fasting: false, holidays: [], ramadan: false, names: [] };
    if (r.kind === "FASTING") e.fasting = true;
    if (r.kind === "HOLIDAY") e.holidays.push(r.name);
    if (r.kind === "RAMADAN") e.ramadan = true;
    e.names.push(r.name);
    byDay.set(k, e);
  }
  return [...byDay.entries()].map(([date, e]) => ({ date, ...e }));
}

export function todayContext(business: Business) {
  const now = businessNow(business);
  const p = addisParts(now);
  return {
    date: addisDayKey(now),
    weekday: weekdayName(now),
    time: `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`,
    ethiopianDate: ethiopianLabel(p.year, p.month, p.day),
  };
}

/** Cheapest discount per redemption among offers that pass the cost floors (for feasibility). */
export function cheapestOfferCostCents(menu: MenuLike[]): number {
  let best = Infinity;
  for (const item of menu) {
    for (const spec of [
      { type: "DISCOUNT" as const, itemId: item.id, discountPercent: 15 },
      { type: "TWO_FOR_ONE" as const, itemId: item.id },
    ]) {
      const ev = evaluateOffer(spec, menu);
      if (ev.ok && ev.unitCostCents > 0) best = Math.min(best, ev.unitCostCents);
    }
    for (const free of menu) {
      if (free.id === item.id) continue;
      const ev = evaluateOffer({ type: "FREE_ADDON", itemId: item.id, freeItemId: free.id, quantity: 1 }, menu);
      if (ev.ok && ev.unitCostCents > 0) best = Math.min(best, ev.unitCostCents);
    }
  }
  return Number.isFinite(best) ? best : 0;
}

export function contextBlock(data: unknown): string {
  return `CONTEXT_JSON:\n${JSON.stringify(data, null, 1)}`;
}
