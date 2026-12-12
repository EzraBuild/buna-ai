import { db } from "@/lib/db";
import type { Business, Customer } from "@/generated/prisma/client";
import { sendMessage } from "@/lib/telegram/api";
import { notifyOwner } from "@/lib/notify";
import { businessNow, dayTimeLabel, shortDate } from "@/lib/time";

/**
 * Events (e.g. a live music night) take RSVPs through the bot, with the same flow as bookings:
 * the customer asks, capacity is checked in code, and the owner confirms with one tap.
 */

export async function startRsvp(business: Business, customer: Customer, shortCode: string): Promise<void> {
  const ev = await db.event.findUnique({ where: { shortCode } });
  const now = businessNow(business);
  if (!ev || ev.businessId !== business.id || ev.status === "CANCELLED" || ev.startsAt < now) {
    await sendMessage(customer.telegramUserId, "Sorry, this event isn't taking RSVPs any more.");
    return;
  }
  const taken = await seatsTaken(ev.id);
  if (taken >= ev.capacity) {
    await sendMessage(customer.telegramUserId, `Sorry, ${ev.title} is full.`);
    return;
  }
  await sendMessage(
    customer.telegramUserId,
    `${ev.title} at ${business.name}\n${shortDate(ev.startsAt)}, ${dayTimeLabel(ev.startsAt)}\n${ev.description ?? ""}\n\nHow many people are coming?`.trim(),
    {
      keyboard: {
        inline_keyboard: [[1, 2, 3, 4].map((n) => ({ text: String(n), callback_data: `rsvp:${ev.id}:${n}` }))],
      },
    },
  );
}

async function seatsTaken(eventId: string): Promise<number> {
  const agg = await db.rsvp.aggregate({ where: { eventId, status: { in: ["REQUESTED", "CONFIRMED"] } }, _sum: { partySize: true } });
  return agg._sum.partySize ?? 0;
}

export async function handleRsvpCallback(business: Business, customer: Customer, eventId: string, sizeText: string): Promise<void> {
  const size = Number(sizeText);
  const ev = await db.event.findUnique({ where: { id: eventId } });
  if (!ev || ev.businessId !== business.id || !Number.isInteger(size) || size < 1 || size > 10) return;
  const taken = await seatsTaken(ev.id);
  const existing = await db.rsvp.findUnique({ where: { eventId_customerId: { eventId, customerId: customer.id } } });
  const already = existing && existing.status !== "DECLINED" && existing.status !== "CANCELLED" ? existing.partySize : 0;
  if (taken - already + size > ev.capacity) {
    await sendMessage(customer.telegramUserId, `Sorry, there are only ${Math.max(0, ev.capacity - taken + already)} places left.`);
    return;
  }
  const rsvp = await db.rsvp.upsert({
    where: { eventId_customerId: { eventId, customerId: customer.id } },
    create: { businessId: business.id, eventId, customerId: customer.id, partySize: size },
    update: { partySize: size, status: "REQUESTED" },
  });
  await sendMessage(customer.telegramUserId, `Thanks! I've asked ${business.name} to confirm ${size} for ${ev.title}. I'll tell you as soon as they do.`);
  await notifyOwner(business.id, `RSVP for ${ev.title}: ${customer.firstName ?? "A customer"}, ${size} ${size === 1 ? "person" : "people"}.\n${taken - already + size} of ${ev.capacity} places taken.`, {
    keyboard: { inline_keyboard: [[{ text: "Confirm", callback_data: `rv:${rsvp.id}:y`, style: "success" }, { text: "Decline", callback_data: `rv:${rsvp.id}:n` }]] },
    kind: "rsvp",
  });
}
