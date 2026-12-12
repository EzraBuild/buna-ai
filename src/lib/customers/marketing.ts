import { db } from "@/lib/db";
import type { Customer } from "@/generated/prisma/client";
import { sendMessage, TelegramError, type InlineKeyboard } from "@/lib/telegram/api";

/**
 * The only way Buna sends a marketing message to a customer. Consent is re-read from the
 * database right before sending: a customer who didn't tap "Yes, send me offers", or who
 * sent /stop, never gets one. (Answers to their own questions are not marketing.)
 */
export class NoConsentError extends Error {
  constructor(customerId: string) {
    super(`Customer ${customerId} hasn't opted in to offers.`);
    this.name = "NoConsentError";
  }
}

export async function sendMarketing(customerId: string, text: string, keyboard?: InlineKeyboard): Promise<"sent" | "blocked"> {
  const c = await db.customer.findUnique({ where: { id: customerId } });
  if (!c || !c.marketingConsent || !c.consentAt) throw new NoConsentError(customerId);
  if (c.botBlocked) return "blocked";
  try {
    await sendMessage(c.telegramUserId, text, { keyboard });
    return "sent";
  } catch (e) {
    if (e instanceof TelegramError && e.isBlocked) {
      await db.customer.update({ where: { id: c.id }, data: { botBlocked: true } });
      return "blocked";
    }
    throw e;
  }
}

export function canMarketTo(c: Pick<Customer, "marketingConsent" | "consentAt" | "botBlocked">): boolean {
  return c.marketingConsent && Boolean(c.consentAt) && !c.botBlocked;
}
