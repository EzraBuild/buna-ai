import { z } from "zod";
import { priceNumber } from "@/lib/money";
import { addisDate, addisParts, addDays, hourRangeLabel, clockLabel, weekdayName, MS_DAY } from "@/lib/time";

/**
 * Offer economics, all in code. The Manager proposes an offer; this module computes what it
 * costs, checks it against cost floors and the never-discount list, and writes the offer text.
 * A model never writes a price or an offer's terms.
 */

export const offerSpecSchema = z.object({
  type: z.enum(["DISCOUNT", "TWO_FOR_ONE", "FREE_ADDON"]),
  itemId: z.string().describe("Menu item id the offer is on"),
  discountPercent: z.number().int().optional().describe("DISCOUNT only: 5 to 50"),
  freeItemId: z.string().optional().describe("FREE_ADDON only: the item given free"),
  quantity: z.number().int().optional().describe("FREE_ADDON only: how many of itemId must be bought (1 to 3)"),
});
export type OfferSpec = z.infer<typeof offerSpecSchema>;

export const offerWindowSchema = z.object({
  days: z.array(z.number().int()).describe("Weekdays the offer runs, 0 Sunday to 6 Saturday"),
  startHour: z.number().int().describe("Start hour, 24h Addis time"),
  endHour: z.number().int().describe("End hour, 24h Addis time"),
});
export type OfferWindow = z.infer<typeof offerWindowSchema>;

export type MenuLike = {
  id: string;
  name: string;
  nameAm?: string | null;
  priceCents: number;
  costFloorCents: number;
  available: boolean;
  neverDiscount: boolean;
  fastingFriendly?: boolean;
};

export type OfferEvaluation =
  | {
      ok: true;
      unitCostCents: number; // discount given per redemption
      customerPaysCents: number; // what the customer pays for the deal
      offerText: string;
      offerTextAm: string;
      itemIds: string[];
      pricesShown: Record<string, number>;
    }
  | { ok: false; errors: string[] };

export function evaluateOffer(spec: OfferSpec, menu: MenuLike[]): OfferEvaluation {
  const errors: string[] = [];
  const item = menu.find((m) => m.id === spec.itemId);
  if (!item) return { ok: false, errors: [`Offer item ${spec.itemId} is not on the menu.`] };
  if (!item.available) errors.push(`${item.name} is sold out.`);
  if (item.neverDiscount) errors.push(`${item.name} is on the owner's never-discount list.`);

  if (spec.type === "TWO_FOR_ONE") {
    // Customer pays one price for two items: each item sells at half price.
    if (item.priceCents < 2 * item.costFloorCents) {
      errors.push(`2-for-1 ${item.name} sells each at ${priceNumber(item.priceCents / 2)} birr, below its cost floor of ${priceNumber(item.costFloorCents)} birr.`);
    }
    if (errors.length) return { ok: false, errors };
    return {
      ok: true,
      unitCostCents: item.priceCents,
      customerPaysCents: item.priceCents,
      offerText: `2-for-1 ${item.name}`,
      offerTextAm: `${item.nameAm ?? item.name} 2 በ1`,
      itemIds: [item.id],
      pricesShown: { [item.id]: item.priceCents },
    };
  }

  if (spec.type === "DISCOUNT") {
    const pct = spec.discountPercent;
    if (pct === undefined || !Number.isInteger(pct) || pct < 5 || pct > 50) {
      errors.push("A discount must be a whole percentage from 5 to 50.");
      return { ok: false, errors };
    }
    const discounted = Math.round((item.priceCents * (100 - pct)) / 100);
    if (discounted < item.costFloorCents) {
      errors.push(`${pct}% off ${item.name} is ${priceNumber(discounted)} birr, below its cost floor of ${priceNumber(item.costFloorCents)} birr.`);
    }
    if (errors.length) return { ok: false, errors };
    return {
      ok: true,
      unitCostCents: item.priceCents - discounted,
      customerPaysCents: discounted,
      offerText: `${pct}% off ${item.name} (${priceNumber(discounted)} birr instead of ${priceNumber(item.priceCents)})`,
      offerTextAm: `${item.nameAm ?? item.name} ${pct}% ቅናሽ (${priceNumber(discounted)} ብር፣ ከ${priceNumber(item.priceCents)} ብር ይልቅ)`,
      itemIds: [item.id],
      pricesShown: { [item.id]: item.priceCents },
    };
  }

  // FREE_ADDON: buy `quantity` of the item, get the free item free.
  const free = spec.freeItemId ? menu.find((m) => m.id === spec.freeItemId) : undefined;
  const qty = spec.quantity ?? 1;
  if (!free) errors.push(`Free item ${spec.freeItemId ?? "(missing)"} is not on the menu.`);
  if (!Number.isInteger(qty) || qty < 1 || qty > 3) errors.push("A free add-on needs 1 to 3 qualifying items.");
  if (free && !free.available) errors.push(`${free.name} is sold out.`);
  if (free && free.neverDiscount) errors.push(`${free.name} is on the owner's never-discount list.`);
  if (free && free.id === item.id) errors.push("Use 2-for-1 to give the same item free.");
  if (errors.length || !free) return { ok: false, errors };
  const revenue = qty * item.priceCents;
  const floor = qty * item.costFloorCents + free.costFloorCents;
  if (revenue < floor) {
    errors.push(`Free ${free.name} with ${qty} ${item.name} brings ${priceNumber(revenue)} birr, below the combined cost floor of ${priceNumber(floor)} birr.`);
    return { ok: false, errors };
  }
  const withText = qty === 1 ? `any ${item.name}` : `${qty} ${item.name}`;
  return {
    ok: true,
    unitCostCents: free.priceCents,
    customerPaysCents: revenue,
    offerText: `Free ${free.name} with ${withText}`,
    offerTextAm: `ከ${qty} ${item.nameAm ?? item.name} ጋር ${free.nameAm ?? free.name} በነጻ`,
    itemIds: [item.id, free.id],
    pricesShown: { [item.id]: item.priceCents, [free.id]: free.priceCents },
  };
}

export function maxRedemptionsFor(budgetCents: number, unitCostCents: number): number {
  if (unitCostCents <= 0) return 0;
  return Math.floor(budgetCents / unitCostCents);
}

export function validateWindow(w: OfferWindow): string[] {
  const errors: string[] = [];
  if (w.days.length === 0) errors.push("An offer needs at least one day.");
  if (w.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) errors.push("Offer days must be 0 (Sunday) to 6 (Saturday).");
  if (w.startHour < 6 || w.endHour > 23 || w.startHour >= w.endHour) errors.push("Offer hours must be within 6:00 to 23:00, start before end.");
  return errors;
}

/** Codes may be redeemed up to this long after the window ends (staff can be busy). */
export const REDEEM_GRACE_MS = 15 * 60_000;

/**
 * The window occurrence a code claimed at `at` is for: today's window if it hasn't ended,
 * otherwise the next day the offer runs. Null if none falls inside the campaign dates.
 */
export function nextWindowOccurrence(
  window: OfferWindow,
  at: Date,
  campaign: { startsAt: Date; endsAt: Date },
): { start: Date; end: Date } | null {
  const from = at < campaign.startsAt ? campaign.startsAt : at;
  for (let i = 0; i < 15; i++) {
    const day = addDays(from, i);
    const p = addisParts(day);
    if (!window.days.includes(p.weekday)) continue;
    const start = addisDate(p.year, p.month, p.day, window.startHour);
    const end = addisDate(p.year, p.month, p.day, window.endHour);
    if (end.getTime() <= from.getTime()) continue;
    if (end.getTime() <= campaign.startsAt.getTime() || start.getTime() >= campaign.endsAt.getTime()) continue;
    return { start, end: end.getTime() > campaign.endsAt.getTime() ? campaign.endsAt : end };
  }
  return null;
}

/** "today 3–5 pm", "tomorrow 3–5 pm", "Friday 3–5 pm" */
export function occurrenceLabel(occ: { start: Date; end: Date }, now: Date): string {
  const s = addisParts(occ.start);
  const e = addisParts(occ.end);
  const range = hourRangeLabel(s.hour, e.hour);
  const dayDiff = Math.round((addisDate(s.year, s.month, s.day).getTime() - addisDate(addisParts(now).year, addisParts(now).month, addisParts(now).day).getTime()) / MS_DAY);
  if (dayDiff === 0) return `today ${range}`;
  if (dayDiff === 1) return `tomorrow ${range}`;
  return `${weekdayName(occ.start)} ${range}`;
}

export function untilLabel(occ: { start: Date; end: Date }, now: Date): string {
  const e = addisParts(occ.end);
  const s = addisParts(occ.start);
  const sameDay = addisParts(now).day === s.day && addisParts(now).month === s.month;
  return sameDay ? clockLabel(e.hour, e.minute) : `${weekdayName(occ.end)} ${clockLabel(e.hour, e.minute)}`;
}

export function windowLabel(w: OfferWindow): string {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const days = [...w.days].sort((a, b) => a - b);
  const weekdays = [1, 2, 3, 4, 5];
  const dayText =
    days.length === 7
      ? "every day"
      : days.length === 5 && weekdays.every((d) => days.includes(d))
        ? "Mon–Fri"
        : days.map((d) => names[d]).join(", ");
  return `${dayText} ${hourRangeLabel(w.startHour, w.endHour)}`;
}
