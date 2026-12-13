import { parseCallbackData } from "@/lib/telegram/callback-data";
import { db } from "@/lib/db";
import type { Business, Member } from "@/generated/prisma/client";
import { tgUpdate, type TgCallback, type TgChatMemberUpdated, type TgMessage } from "@/lib/telegram/types";
import { answerCallback, sendMessage, tg } from "@/lib/telegram/api";
import { handleOwnerMessage, handleOwnerCallback } from "@/lib/telegram/owner";
import { handleStaffMessage } from "@/lib/telegram/staff";
import { handleCustomerMessage, handleCustomerCallback, handleCustomerStart } from "@/lib/telegram/customer";
import { t } from "@/lib/telegram/messages";
import { defaultBusiness, setChatContext } from "@/lib/telegram/context";

export { defaultBusiness, setChatContext };

/**
 * One bot serves owners, staff and customers. Every tap is checked against the sender's
 * Telegram id: only owners approve, only staff redeem, everyone else is a customer.
 */

export type Actor =
  | { kind: "owner"; business: Business; member: Member }
  | { kind: "staff"; business: Business; member: Member }
  | { kind: "customer"; business: Business };

export async function resolveActor(telegramUserId: string): Promise<Actor | null> {
  const ctx = await db.chatContext.findUnique({ where: { telegramUserId } });
  const members = await db.member.findMany({
    where: { telegramUserId, active: true },
    include: { business: true },
    orderBy: { createdAt: "asc" },
  });
  if (ctx?.mode !== "customer" && members.length > 0) {
    const m = members.find((x) => x.businessId === ctx?.businessId) ?? members[0];
    const { business, ...member } = m;
    return { kind: m.role === "OWNER" ? "owner" : "staff", business, member };
  }
  const business = ctx ? await db.business.findUnique({ where: { id: ctx.businessId } }) : await defaultBusiness();
  if (!business) return null;
  return { kind: "customer", business };
}

export async function handleUpdate(raw: unknown, updateId?: number): Promise<void> {
  const update = tgUpdate.parse(raw);
  const key = String(updateId ?? update.update_id);
  if (update.my_chat_member) return onMyChatMember(update.my_chat_member);
  if (update.callback_query) return onCallback(update.callback_query, key);
  const msg = update.message;
  if (!msg || !msg.from || msg.from.is_bot || msg.chat.type !== "private") return;
  return onPrivateMessage(msg, key);
}

async function onPrivateMessage(msg: TgMessage, updateKey: string): Promise<void> {
  const from = msg.from!;
  const tgId = String(from.id);
  const text = (msg.text ?? "").trim();

  if (text === "/whoami") {
    await sendMessage(tgId, `Your Telegram id is ${tgId}.`);
    return;
  }

  if (text.startsWith("/start")) {
    const param = text.split(/\s+/)[1] ?? "";
    if (param.startsWith("own_") || param.startsWith("stf_")) return linkMember(param, msg);
    return handleCustomerStart(msg, param, updateKey);
  }

  const actor = await resolveActor(tgId);
  if (!actor) {
    await sendMessage(tgId, "This bot isn't set up for a café yet. Please try again later.");
    return;
  }

  if (text === "/as_customer" && actor.kind !== "customer") {
    await setChatContext(tgId, actor.business.id, "customer");
    await sendMessage(tgId, `You're now talking to the bot as a customer of ${actor.business.name}. Send /as_owner to switch back.`);
    return;
  }
  if (text === "/as_owner") {
    const member = await db.member.findFirst({ where: { telegramUserId: tgId, active: true } });
    if (member) {
      await setChatContext(tgId, member.businessId, member.role === "OWNER" ? "owner" : "staff");
      await sendMessage(tgId, member.role === "OWNER" ? "You're back in owner mode." : "You're back in staff mode.");
      return;
    }
  }

  switch (actor.kind) {
    case "owner":
      return handleOwnerMessage(actor.business, actor.member, msg, updateKey);
    case "staff":
      return handleStaffMessage(actor.business, actor.member, msg, updateKey);
    case "customer":
      return handleCustomerMessage(actor.business, msg, updateKey);
  }
}

async function linkMember(param: string, msg: TgMessage): Promise<void> {
  const from = msg.from!;
  const tgId = String(from.id);
  const token = param.slice(4);
  const member = await db.member.findUnique({ where: { linkToken: token }, include: { business: true } });
  const expectedRole = param.startsWith("own_") ? "OWNER" : "STAFF";
  if (!member || !member.active || member.role !== expectedRole) {
    await sendMessage(tgId, "This link isn't valid any more. Ask the owner for a new one from Buna's Setup page.");
    return;
  }
  if (member.telegramUserId && member.telegramUserId !== tgId) {
    await sendMessage(tgId, "This link has already been used by another Telegram account. Ask the owner for a new one.");
    return;
  }
  const clash = await db.member.findFirst({ where: { businessId: member.businessId, telegramUserId: tgId, NOT: { id: member.id } } });
  if (clash) {
    await sendMessage(tgId, `You're already linked to ${member.business.name}.`);
    return;
  }
  await db.member.update({
    where: { id: member.id },
    data: { telegramUserId: tgId, telegramName: from.first_name ?? from.username ?? null, linkedAt: new Date() },
  });
  await setChatContext(tgId, member.businessId, member.role === "OWNER" ? "owner" : "staff");
  if (member.role === "OWNER" && !member.business.setupCompletedAt) {
    // With the owner reachable for approvals and the brief, the café joins the scheduler's daily duties.
    await db.business.update({ where: { id: member.businessId }, data: { setupCompletedAt: new Date() } });
  }
  // Owners get their own command menu in this chat.
  if (member.role === "OWNER") {
    await tg("setMyCommands", {
      scope: { type: "chat", chat_id: Number(tgId) },
      commands: [
        { command: "brief", description: "Today's brief" },
        { command: "goal", description: "Your goal and progress" },
        { command: "plan", description: "The current plan" },
        { command: "approvals", description: "What's waiting for you" },
        { command: "today", description: "Today's customers, e.g. /today 45" },
        { command: "level", description: "Buna's autonomy level" },
        { command: "pause", description: "Pause all posting" },
        { command: "resume", description: "Resume posting" },
      ],
    }).catch(() => {});
  }
  const lang = member.business.language;
  await sendMessage(tgId, member.role === "OWNER" ? t(lang, "ownerLinked", { cafe: member.business.name }) : t(lang, "staffLinked", { cafe: member.business.name, name: member.name }));
}

/** The bot was added to (or removed from) a channel. The person who did it must be an owner. */
async function onMyChatMember(u: TgChatMemberUpdated): Promise<void> {
  if (u.chat.type !== "channel") return;
  const tgId = String(u.from.id);
  const owner = await db.member.findFirst({ where: { telegramUserId: tgId, role: "OWNER", active: true }, include: { business: true } });
  const status = u.new_chat_member.status;
  if (!owner) {
    // Not added by a linked owner: ignore, but tell the person if we can.
    await sendMessage(tgId, "I was added to a channel, but you're not linked as a café owner yet. Link your Telegram from Buna's Setup page first, then add me again.").catch(() => {});
    return;
  }
  const business = owner.business;
  const channelId = String(u.chat.id);
  if (status === "administrator" && u.new_chat_member.can_post_messages !== false) {
    await db.business.update({ where: { id: business.id }, data: { telegramChannelId: channelId, telegramChannelTitle: u.chat.title ?? null } });
    await db.platformAccount.upsert({
      where: { businessId_platform: { businessId: business.id, platform: "TELEGRAM" } },
      create: { businessId: business.id, platform: "TELEGRAM", status: "CONNECTED", externalId: channelId, displayName: u.chat.title ?? null, connectedAt: new Date() },
      update: { status: "CONNECTED", externalId: channelId, displayName: u.chat.title ?? null, connectedAt: new Date(), lastError: null },
    });
    await sendMessage(tgId, t(business.language, "channelLinked", { channel: u.chat.title ?? "your channel" }));
  } else if (status === "administrator") {
    await sendMessage(tgId, t(business.language, "channelNeedsPost", { channel: u.chat.title ?? "the channel" }));
  } else if (business.telegramChannelId === channelId) {
    await db.business.update({ where: { id: business.id }, data: { telegramChannelId: null } });
    await db.platformAccount.updateMany({
      where: { businessId: business.id, platform: "TELEGRAM" },
      data: { status: "REVOKED", lastError: `Bot is now "${status}" in the channel` },
    });
    await sendMessage(tgId, t(business.language, "channelLost", { channel: u.chat.title ?? "your channel" }));
  }
}

async function onCallback(cb: TgCallback, updateKey: string): Promise<void> {
  const tgId = String(cb.from.id);
  // Untrusted input: only well-formed data with a known kind goes any further.
  const parsed = parseCallbackData(cb.data);
  if (!parsed) {
    await answerCallback(cb.id, "That button has expired.");
    return;
  }
  const data = parsed.raw;
  const actor = await resolveActor(tgId);
  if (!actor) {
    await answerCallback(cb.id, "Not available.");
    return;
  }
  if (actor.kind === "owner") {
    const handled = await handleOwnerCallback(actor.business, actor.member, cb, data, updateKey);
    if (handled) return;
  }
  const handled = await handleCustomerCallback(actor.business, cb, data, updateKey, actor.kind);
  if (!handled) await answerCallback(cb.id, actor.kind === "staff" ? "Only the owner can do that." : "That button has expired.");
}
