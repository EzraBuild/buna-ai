import { db } from "@/lib/db";
import { sendMessage, TelegramError, type InlineKeyboard } from "@/lib/telegram/api";
import { alertDeveloper } from "@/lib/alerts";

/** Telegram user ids of the business's linked owners. */
export async function ownerChatIds(businessId: string): Promise<string[]> {
  const owners = await db.member.findMany({
    where: { businessId, role: "OWNER", active: true, telegramUserId: { not: null } },
    select: { telegramUserId: true },
  });
  return owners.map((o) => o.telegramUserId!).filter(Boolean);
}

/**
 * Send a message to the owner in Telegram. If no owner has linked Telegram yet, the message
 * is kept as a business alert that the dashboard's Today screen shows, so it is never lost.
 * Returns the sent message ids (empty if it could only be stored).
 */
export async function notifyOwner(
  businessId: string,
  text: string,
  opts: { keyboard?: InlineKeyboard; kind?: string; html?: boolean } = {},
): Promise<{ chatId: string; messageId: number }[]> {
  const chats = await ownerChatIds(businessId);
  if (chats.length === 0) {
    await db.alert.create({
      data: { businessId, kind: opts.kind ?? "owner_message", severity: "info", message: text },
    });
    return [];
  }
  const sent: { chatId: string; messageId: number }[] = [];
  for (const chatId of chats) {
    try {
      const m = await sendMessage(chatId, text, { keyboard: opts.keyboard, html: opts.html });
      sent.push({ chatId, messageId: m.message_id });
    } catch (e) {
      if (e instanceof TelegramError && e.isBlocked) {
        await db.alert.create({
          data: { businessId, kind: "owner_unreachable", severity: "warning", message: `The owner blocked the bot. Message not delivered: ${text.slice(0, 200)}` },
        });
        continue;
      }
      throw e;
    }
  }
  if (sent.length === 0 && chats.length > 0) {
    await alertDeveloper({ kind: "owner_unreachable", message: `Could not reach any owner of business ${businessId}.`, businessId, dedupeKey: `unreachable:${businessId}` });
  }
  return sent;
}
