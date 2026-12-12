import { db } from "@/lib/db";
import type { Business, Conversation, Customer } from "@/generated/prisma/client";
import { notifyOwner } from "@/lib/notify";
import { sendMessage } from "@/lib/telegram/api";
import { t } from "@/lib/telegram/messages";
import { businessNow } from "@/lib/time";

/** The customer's open conversation with the café (created on first message). */
export async function openConversation(business: Business, customer: Customer): Promise<Conversation> {
  const existing = await db.conversation.findFirst({
    where: { businessId: business.id, customerId: customer.id, kind: "customer", status: { in: ["OPEN", "HANDED_OFF"] } },
    orderBy: { lastMessageAt: "desc" },
  });
  if (existing) return existing;
  return db.conversation.create({ data: { businessId: business.id, customerId: customer.id, kind: "customer" } });
}

export async function logMessage(business: Business, conversationId: string, role: "customer" | "bot" | "owner", text: string, data?: object) {
  const now = businessNow(business);
  await db.message.create({ data: { businessId: business.id, conversationId, role, text, data: data ?? undefined, createdAt: now } });
  await db.conversation.update({ where: { id: conversationId }, data: { lastMessageAt: now } });
}

/**
 * Hand the conversation to the owner: the customer is told the owner will reply,
 * and the owner gets the full conversation with a Reply button.
 */
export async function handOff(business: Business, customer: Customer, conversation: Conversation, reason: string): Promise<void> {
  await db.conversation.update({ where: { id: conversation.id }, data: { status: "HANDED_OFF", handoffReason: reason } });
  const reply = t(customer.language, "handoff");
  await sendMessage(customer.telegramUserId, reply);
  await logMessage(business, conversation.id, "bot", reply, { handoff: true });
  const recent = await db.message.findMany({ where: { conversationId: conversation.id }, orderBy: { createdAt: "desc" }, take: 8 });
  const transcript = recent
    .reverse()
    .map((m) => `${m.role === "customer" ? customer.firstName ?? "Customer" : m.role === "owner" ? "You" : "Buna"}: ${m.text}`)
    .join("\n");
  await notifyOwner(business.id, `A customer needs you (${reason}).\n\n${transcript}`, {
    keyboard: { inline_keyboard: [[{ text: `Reply to ${customer.firstName ?? "customer"}`, callback_data: `hr:${conversation.id}` }]] },
    kind: "handoff",
  });
}
