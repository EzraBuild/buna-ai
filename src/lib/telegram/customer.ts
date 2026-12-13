import { deleteCustomerData, exportCustomerData } from "@/lib/customers/privacy";
import { hit, LIMITS } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import type { Business, Customer } from "@/generated/prisma/client";
import type { TgCallback, TgMessage } from "@/lib/telegram/types";
import { answerCallback, editKeyboard, sendDocument, sendMessage, sendTyping } from "@/lib/telegram/api";
import { t } from "@/lib/telegram/messages";
import { upsertCustomer, claimOffer, type ClaimResult } from "@/lib/attribution/claim";
import { getOrCreateCard } from "@/lib/retention/loyalty";
import { enqueue } from "@/lib/jobs/queue";
import { normalizeCode } from "@/lib/crypto";
import { businessNow } from "@/lib/time";
import { defaultBusiness, setChatContext } from "@/lib/telegram/context";

/**
 * Customers: claim offers from tracked links, ask the Concierge, manage their data.
 * Marketing consent is an explicit tap on "Yes, send me offers", never assumed.
 */

async function businessForStart(param: string, telegramUserId: string): Promise<Business | null> {
  if (param && !["card", ""].includes(param)) {
    const link = await db.offerLink.findUnique({ where: { startParam: param }, include: { business: true } });
    if (link) return link.business;
    if (param.startsWith("ev_")) {
      const ev = await db.event.findUnique({ where: { shortCode: param.slice(3) }, include: { business: true } });
      if (ev) return ev.business;
    }
    if (param.startsWith("biz_")) {
      const b = await db.business.findUnique({ where: { slug: param.slice(4) } });
      if (b) return b;
    }
  }
  const ctx = await db.chatContext.findUnique({ where: { telegramUserId } });
  if (ctx) return db.business.findUnique({ where: { id: ctx.businessId } });
  return defaultBusiness();
}

export async function handleCustomerStart(msg: TgMessage, param: string, updateKey: string): Promise<void> {
  const from = msg.from!;
  const tgId = String(from.id);
  const business = await businessForStart(param, tgId);
  if (!business) {
    await sendMessage(tgId, "This bot isn't set up for a café yet. Please try again later.");
    return;
  }
  // A linked owner or staff member tapping a customer link is treated as a customer for this chat.
  const ctx = await db.chatContext.findUnique({ where: { telegramUserId: tgId } });
  const isMember = await db.member.findFirst({ where: { telegramUserId: tgId, businessId: business.id, active: true } });
  if (!isMember || ctx?.mode === "customer" || param) {
    if (!isMember || ctx?.mode === "customer") await setChatContext(tgId, business.id, "customer");
  }
  const customer = await upsertCustomer(business, from);
  const lang = customer.language;

  if (param.startsWith("ev_")) {
    const { startRsvp } = await import("@/lib/retention/events");
    await startRsvp(business, customer, param.slice(3));
    return;
  }
  if (param === "card") {
    await sendCard(business, customer);
    return;
  }
  if (!param || param.startsWith("biz_")) {
    await sendMessage(tgId, t(lang, "customerWelcome", { cafe: business.name }));
    // A plain /start is how someone who sent /stop changes their mind ("Send /start to change your mind"), so ask again.
    await maybeAskConsent(business, customer, { again: true });
    return;
  }

  if (!(await hit(`claim:${business.id}:${tgId}`, LIMITS.claim, businessNow(business))).allowed) {
    await sendMessage(tgId, lang === "am" ? "ብዙ ሙከራዎች። እባክዎ ከጥቂት ደቂቃዎች በኋላ ይሞክሩ።" : "That's a lot of tries. Please wait a few minutes and try again.");
    return;
  }
  const result = await claimOffer(business, customer, param);
  await sendClaimResult(business, customer, result);
  if (result.kind === "issued" || result.kind === "existing") await maybeAskConsent(business, customer);
  void updateKey;
}

export async function sendClaimResult(business: Business, customer: Customer, result: ClaimResult): Promise<void> {
  const lang = customer.language;
  const chat = customer.telegramUserId;
  switch (result.kind) {
    case "issued":
      await sendMessage(chat, t(lang, "codeIssued", { code: result.code, offer: result.offerText, cafe: business.name, when: result.when, until: result.until }));
      return;
    case "existing":
      await sendMessage(chat, t(lang, "codeAlready", { code: result.code, until: result.until }));
      return;
    case "already_redeemed":
      await sendMessage(chat, t(lang, "codeAlreadyUsed"));
      return;
    case "full":
      await sendMessage(chat, t(lang, "offerFull"));
      return;
    case "paused":
      await sendMessage(chat, t(lang, "offerPaused"));
      return;
    case "ended":
    case "not_found":
      await sendMessage(chat, t(lang, "offerEnded"));
      return;
  }
}

async function maybeAskConsent(business: Business, customer: Customer, opts: { again?: boolean } = {}): Promise<void> {
  if (customer.marketingConsent) return; // already in
  if (customer.consentAt && !opts.again) return; // they've answered before; a claim doesn't ask twice
  await sendMessage(
    customer.telegramUserId,
    `${t(customer.language, "consentAsk", { cafe: business.name })}\n\nYour first name, language and visits are stored on servers outside Ethiopia. /mydata shows what's kept.`,
    {
      keyboard: {
        inline_keyboard: [
          [
            { text: t(customer.language, "consentYes"), callback_data: "consent:y" },
            { text: t(customer.language, "consentNo"), callback_data: "consent:n" },
          ],
        ],
      },
    },
  );
}

export async function sendCard(business: Business, customer: Customer): Promise<void> {
  const card = await getOrCreateCard(business, customer);
  await sendMessage(
    customer.telegramUserId,
    t(customer.language, "card", { cafe: business.name, number: card.number, stamps: card.stamps, goal: business.loyaltyStampsGoal, reward: business.loyaltyReward }),
  );
}

export async function handleCustomerMessage(business: Business, msg: TgMessage, updateKey: string): Promise<void> {
  const from = msg.from!;
  const customer = await upsertCustomer(business, from);
  const chat = customer.telegramUserId;
  const lang = customer.language;
  const text = (msg.text ?? msg.caption ?? "").trim();

  switch (text.split(/\s+/)[0]) {
    case "/stop":
      await db.customer.update({ where: { id: customer.id }, data: { marketingConsent: false, consentAt: businessNow(business) } });
      await sendMessage(chat, t(lang, "stopped", { cafe: business.name }));
      return;
    case "/mydata": {
      // Exactly what's stored: a summary, and every record as a JSON file.
      const data = await exportCustomerData(customer.id);
      await sendMessage(
        chat,
        t(lang, "mydata", {
          cafe: business.name,
          name: customer.firstName ?? "(not shared)",
          language: customer.language === "am" ? "Amharic" : "English",
          birthMonth: customer.birthMonth ? String(customer.birthMonth) : "(not shared)",
          consent: customer.marketingConsent ? "yes" : "no",
          visits: customer.visits,
          codes: data.codes.length,
          redemptions: data.redemptions.length,
          stamps: data.loyaltyCard?.stamps ?? 0,
          bookings: data.bookings.length + data.rsvps.length,
          ratings: data.feedback.length,
          messages: data.conversations.reduce((n, c) => n + c.messages.length, 0),
        }),
      );
      await sendDocument(chat, { data: new TextEncoder().encode(JSON.stringify(data, null, 2)), filename: `my-data-${business.slug}.json`, mime: "application/json" });
      return;
    }
    case "/delete":
      await sendMessage(chat, t(lang, "deleteConfirm", { cafe: business.name }), {
        keyboard: { inline_keyboard: [[{ text: "Yes, delete my data", callback_data: "del:y", style: "danger" }, { text: "Cancel", callback_data: "del:n" }]] },
      });
      return;
    case "/card":
      await sendCard(business, customer);
      return;
    case "/lang": {
      const next = customer.language === "am" ? "en" : "am";
      await db.customer.update({ where: { id: customer.id }, data: { language: next } });
      await sendMessage(chat, next === "am" ? "ቋንቋ ወደ አማርኛ ተቀይሯል።" : "Language set to English.");
      return;
    }
    case "/help":
      await sendMessage(chat, t(lang, "customerWelcome", { cafe: business.name }));
      return;
  }

  if (!text) {
    await sendMessage(chat, lang === "am" ? "እባክዎ ጥያቄዎን በጽሑፍ ይላኩ።" : "Please send your question as text.");
    return;
  }

  // A customer typing a code: only staff can redeem, so say so clearly.
  if (normalizeCode(text) && (await db.code.findFirst({ where: { businessId: business.id, code: normalizeCode(text)! } }))) {
    await sendMessage(chat, lang === "am" ? "ኮዱን ቆጣሪው ላይ ለሠራተኛ ያሳዩ። ሠራተኛው ያረጋግጣል።" : "Show this code to staff at the counter. Only staff can confirm it.");
    return;
  }

  // One customer can't flood the Concierge (or the café's model budget).
  if (!(await hit(`concierge:${business.id}:${customer.telegramUserId}`, LIMITS.concierge, businessNow(business))).allowed) {
    await sendMessage(chat, lang === "am" ? "ብዙ መልዕክቶች ደርሰውናል። እባክዎ ትንሽ ቆይተው ይጻፉ።" : "You've sent a lot of messages. Please wait a few minutes before the next one.");
    return;
  }
  // "typing…" straight away; the Concierge's answer follows as soon as it's written.
  await sendTyping(chat);
  // Customer flows in progress (booking slots, rating comment, birth month) are handled by the Concierge job.
  await enqueue({
    type: "customer.message",
    key: `cust-msg:${updateKey}`,
    businessId: business.id,
    payload: { businessId: business.id, customerId: customer.id, text, messageId: msg.message_id },
  });
}

/** Returns true if handled. */
export async function handleCustomerCallback(business: Business, cb: TgCallback, data: string, updateKey: string, actorKind: string): Promise<boolean> {
  const tgId = String(cb.from.id);
  const [kind, arg, arg2] = data.split(":");
  if (!["consent", "del", "rate", "rsvp"].includes(kind)) return false;
  const customer = await db.customer.findUnique({ where: { businessId_telegramUserId: { businessId: business.id, telegramUserId: tgId } } });
  if (!customer) {
    await answerCallback(cb.id, "Send /start first.");
    return true;
  }
  const lang = customer.language;
  const now = businessNow(business);
  const clearButtons = () => (cb.message ? editKeyboard(cb.message.chat.id, cb.message.message_id) : Promise.resolve());

  if (kind === "consent") {
    const yes = arg === "y";
    await db.customer.update({ where: { id: customer.id }, data: { marketingConsent: yes, consentAt: now } });
    await clearButtons();
    await answerCallback(cb.id);
    await sendMessage(tgId, yes ? t(lang, "consentSaved", { cafe: business.name }) : t(lang, "consentDeclined"));
    return true;
  }

  if (kind === "del") {
    await clearButtons();
    await answerCallback(cb.id);
    if (arg !== "y") return true;
    const res = await deleteCustomerData(customer.id);
    await sendMessage(tgId, t(lang, "deleteDone", { cafe: business.name }));
    if (res.upcomingBookings) {
      const { notifyOwner } = await import("@/lib/notify");
      await notifyOwner(business.id, `A customer deleted their data, which cancels ${res.upcomingBookings} upcoming booking(s) they had made.`, { kind: "booking_cancelled_privacy" });
    }
    return true;
  }

  if (kind === "rate") {
    await clearButtons();
    await answerCallback(cb.id, "Thanks!");
    await enqueue({
      type: "customer.rated",
      key: `rated:${arg}`,
      businessId: business.id,
      payload: { businessId: business.id, customerId: customer.id, redemptionId: arg, rating: Number(arg2) },
    });
    return true;
  }

  if (kind === "rsvp") {
    await answerCallback(cb.id);
    const { handleRsvpCallback } = await import("@/lib/retention/events");
    await handleRsvpCallback(business, customer, arg, arg2);
    return true;
  }
  void updateKey;
  void actorKind;
  return false;
}
