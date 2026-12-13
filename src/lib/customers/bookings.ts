import { db } from "@/lib/db";
import type { Business } from "@/generated/prisma/client";
import { notifyOwner } from "@/lib/notify";
import { sendMessage } from "@/lib/telegram/api";
import { t } from "@/lib/telegram/messages";
import { addisParts, businessNow, dayTimeLabel, shortDate } from "@/lib/time";

/**
 * Bookings: the Concierge collects date, time, party size and name and checks the table rules
 * in code; the owner confirms with one tap; the customer gets the answer in the same chat.
 * The Concierge can't confirm a booking on its own.
 */

const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

export function bookingRuleErrors(business: Business, startsAt: Date, partySize: number, now: Date = businessNow(business)): string[] {
  const rules = (business.tableRules ?? {}) as { maxPartySize?: number; bookingOpen?: string; bookingClose?: string; minNoticeMinutes?: number };
  const errors: string[] = [];
  if (Number.isNaN(startsAt.getTime())) return ["That date or time isn't valid."];
  if (partySize > (rules.maxPartySize ?? 8)) errors.push(`we take bookings for up to ${rules.maxPartySize ?? 8} people`);
  if (startsAt.getTime() < now.getTime() + (rules.minNoticeMinutes ?? 60) * 60_000) errors.push(`bookings need at least ${rules.minNoticeMinutes ?? 60} minutes' notice`);
  if (startsAt.getTime() > now.getTime() + 60 * 86_400_000) errors.push("we take bookings up to two months ahead");
  const p = addisParts(startsAt);
  const minutes = p.hour * 60 + p.minute;
  const hours = (business.hours ?? {}) as Record<string, { open: string; close: string } | null>;
  const day = hours[DAYS[p.weekday]];
  const toMin = (s: string) => Number(s.split(":")[0]) * 60 + Number(s.split(":")[1]);
  if (!day) errors.push("the café is closed that day");
  else if (minutes < toMin(day.open) || minutes > toMin(day.close) - 60) errors.push(`we're open ${day.open}–${day.close} that day`);
  const open = rules.bookingOpen ? toMin(rules.bookingOpen) : 0;
  const close = rules.bookingClose ? toMin(rules.bookingClose) : 24 * 60;
  if (minutes < open || minutes > close) errors.push(`bookings are taken between ${rules.bookingOpen} and ${rules.bookingClose}`);
  return errors;
}

export async function createBookingRequest(business: Business, customerId: string, name: string, startsAt: Date, partySize: number, notes: string | null) {
  const customer = await db.customer.findUniqueOrThrow({ where: { id: customerId } });
  const booking = await db.booking.create({ data: { businessId: business.id, customerId, name, startsAt, partySize, notes } });
  const when = `${shortDate(startsAt)}, ${dayTimeLabel(startsAt)}`;
  await sendMessage(customer.telegramUserId, t(customer.language, "bookingSent", { name, party: partySize, when, cafe: business.name }));
  await notifyOwner(business.id, `Booking request: ${name}, ${partySize} ${partySize === 1 ? "person" : "people"}, ${when}.${notes ? `\nNote: ${notes}` : ""}`, {
    keyboard: { inline_keyboard: [[{ text: "Confirm", callback_data: `bk:${booking.id}:y`, style: "success" }, { text: "Decline", callback_data: `bk:${booking.id}:n` }]] },
    kind: "booking",
  });
  return { bookingId: booking.id };
}

export async function decideBooking(business: Business, bookingId: string, confirm: boolean): Promise<{ ok: boolean; message: string }> {
  const booking = await db.booking.findUnique({ where: { id: bookingId }, include: { customer: true } });
  if (!booking || booking.businessId !== business.id) return { ok: false, message: "That booking isn't available." };
  // One conditional update: a double tap (or the dashboard and Telegram at once) decides it once, and only once is the customer told.
  const { count } = await db.booking.updateMany({ where: { id: booking.id, status: "REQUESTED" }, data: { status: confirm ? "CONFIRMED" : "DECLINED" } });
  if (count === 0) {
    const now = await db.booking.findUnique({ where: { id: booking.id }, select: { status: true } });
    return { ok: false, message: `Already ${(now?.status ?? booking.status).toLowerCase()}.` };
  }
  const when = `${shortDate(booking.startsAt)}, ${dayTimeLabel(booking.startsAt)}`;
  await sendMessage(booking.customer.telegramUserId, t(booking.customer.language, confirm ? "bookingConfirmed" : "bookingDeclined", { cafe: business.name, party: booking.partySize, when }));
  return { ok: true, message: confirm ? `Confirmed ${booking.name}'s booking. I've told them.` : `Declined. I've told ${booking.name}.` };
}
