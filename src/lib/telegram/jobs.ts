import { db } from "@/lib/db";
import type { JobHandler } from "@/lib/jobs/runner";
import { handleUpdate } from "@/lib/telegram/router";
import { downloadFile, sendMessage, editKeyboard } from "@/lib/telegram/api";
import { readMenu, createMenuImport, transcribeVoice, type MenuItemDraft } from "@/lib/agents/reader";
import { appUrl } from "@/lib/env";
import { PermanentError, enqueue } from "@/lib/jobs/queue";
import { getFlow, setFlow } from "@/lib/telegram/context";
import { logMessage, openConversation } from "@/lib/customers/conversations";
import { t } from "@/lib/telegram/messages";
import { toCents } from "@/lib/money";

export const jobTelegramUpdate: JobHandler = async (payload) => {
  await handleUpdate(payload);
  return null;
};

async function loadOwner(payload: Record<string, unknown>) {
  const business = await db.business.findUnique({ where: { id: String(payload.businessId) } });
  const member = await db.member.findUnique({ where: { id: String(payload.memberId) } });
  if (!business || !member || member.businessId !== business.id || member.role !== "OWNER" || !member.active) {
    throw new PermanentError("Owner not found for this business");
  }
  return { business, member };
}

/** The owner wrote to Buna. A reply to a customer comes first; everything else goes to the Manager. */
export const jobOwnerMessage: JobHandler = async (payload, job) => {
  const { business, member } = await loadOwner(payload);
  const chatId = String(payload.chatId);
  const text = String(payload.text);

  const flow = await getFlow<{ kind: string; conversationId?: string; approvalId?: string; groupId?: string }>(member.telegramUserId ?? chatId);
  if (flow?.kind === "post_edit" && flow.groupId) {
    const { applyOwnerEdit } = await import("@/lib/content/review");
    const res = await applyOwnerEdit(business, flow.groupId, text);
    if (res.ok) await setFlow(member.telegramUserId ?? chatId, null);
    await sendMessage(chatId, res.message);
    return { edited: flow.groupId, ok: res.ok };
  }
  if (flow?.kind === "approval_change" && flow.approvalId) {
    await setFlow(member.telegramUserId ?? chatId, null);
    const approval = await db.approval.findUnique({ where: { id: flow.approvalId } });
    if (approval && approval.businessId === business.id) {
      await db.approval.update({ where: { id: approval.id }, data: { changeNote: text.slice(0, 1000) } });
      const goal = approval.goalId ? await db.goal.findUnique({ where: { id: approval.goalId } }) : null;
      if (goal && ["ACTIVE", "PLANNING"].includes(goal.status)) {
        await db.note.create({ data: { businessId: business.id, kind: "NOTE", text: `Owner's change to "${approval.title}": ${text.slice(0, 500)}`, handledAt: null } });
        await enqueue({
          type: "manager.replan",
          key: `replan:change:${approval.id}`,
          businessId: business.id,
          payload: { businessId: business.id, goalId: goal.id, trigger: "OWNER_CHANGE", reason: `Owner asked to change "${approval.title}": ${text.slice(0, 300)}` },
        });
        await sendMessage(chatId, "Got it. I'll rework it and send you the new version.");
        return { revising: approval.id };
      }
    }
  }
  if (flow?.kind === "owner_reply" && flow.conversationId) {
    const conv = await db.conversation.findUnique({ where: { id: flow.conversationId }, include: { customer: true } });
    if (conv?.customer && conv.businessId === business.id) {
      await sendMessage(conv.customer.telegramUserId, `${t(conv.customer.language, "ownerReplyPrefix", { cafe: business.name })}${text}`);
      await logMessage(business, conv.id, "owner", text);
      await db.conversation.update({ where: { id: conv.id }, data: { status: "OPEN" } });
      await setFlow(member.telegramUserId ?? chatId, null);
      await sendMessage(chatId, `Sent to ${conv.customer.firstName ?? "the customer"}.`);
      return { relayed: conv.id };
    }
    await setFlow(member.telegramUserId ?? chatId, null);
  }

  const { handleOwnerText } = await import("@/lib/agents/manager/chat");
  return handleOwnerText(business, member, chatId, text, `job:${job.id}`);
};

export const jobOwnerVoice: JobHandler = async (payload, job) => {
  const { business, member } = await loadOwner(payload);
  const chatId = String(payload.chatId);
  const file = await downloadFile(String(payload.fileId));
  const out = await transcribeVoice({ businessId: business.id, audio: { data: file.data, mediaType: String(payload.mimeType ?? "audio/ogg") } });
  await sendMessage(chatId, `I heard: "${out.transcript}"${out.language !== "en" ? `\n(${out.englishSummary})` : ""}`);
  const { handleOwnerText } = await import("@/lib/agents/manager/chat");
  return handleOwnerText(business, member, chatId, out.language === "en" ? out.transcript : `${out.transcript}\n[English: ${out.englishSummary}]`, `job:${job.id}`);
};

export function formatMenuDraft(items: MenuItemDraft[]): string {
  return items
    .map((it) => {
      const flag = it.unclear.length ? "⚠️ " : "";
      const price = it.priceBirr === null ? "price?" : `${it.priceBirr} birr`;
      return `${flag}${it.name}${it.nameAm ? ` (${it.nameAm})` : ""}: ${price}${it.fastingFriendly ? " · fasting" : ""}`;
    })
    .join("\n");
}

export const jobMenuImport: JobHandler = async (payload) => {
  const businessId = String(payload.businessId);
  const chatId = String(payload.chatId);
  const { aiMode } = await import("@/lib/ai/run");
  if (aiMode() === "offline") {
    await sendMessage(chatId, "I can't read photos in offline mode. Please send your menu as text, one item per line, like: Macchiato 60");
    return { skipped: "offline AI" };
  }
  const file = await downloadFile(String(payload.fileId));
  const mediaType = file.path.endsWith(".png") ? "image/png" : "image/jpeg";
  const row = await createMenuImport(businessId, "photo", () => readMenu({ businessId, image: { data: file.data, mediaType } }));
  const items = (row.items ?? []) as unknown as MenuItemDraft[];
  if (items.length === 0) {
    await sendMessage(chatId, "I couldn't find any menu items in that photo. Could you send a clearer, straight-on photo?");
    return { importId: row.id, items: 0 };
  }
  const unclear = items.filter((i) => i.unclear.length > 0).length;
  const checkUrl = `${appUrl()}/app/setup?import=${row.id}`;
  await sendMessage(
    chatId,
    `I read ${items.length} items. Please check them before I save anything${unclear ? ` (${unclear} marked ⚠️ need a look)` : ""}:\n\n${formatMenuDraft(items)}${row.error ? `\n\nNote: ${row.error}` : ""}`,
    {
      keyboard: {
        inline_keyboard: [
          ...(unclear === 0 ? [[{ text: "All correct, save them", callback_data: `mi:${row.id}:save` }]] : []),
          [{ text: "Check and edit in the dashboard", url: checkUrl }],
        ],
      },
    },
  );
  return { importId: row.id, items: items.length, unclear };
};

/** Save a checked menu import. Items are added; an item with the same name is updated. */
export async function saveMenuImport(businessId: string, importId: string, items: MenuItemDraft[]): Promise<number> {
  const imp = await db.menuImport.findUnique({ where: { id: importId } });
  if (!imp || imp.businessId !== businessId) throw new PermanentError("Menu import not found");
  if (imp.status === "SAVED") return 0;
  let saved = 0;
  for (const it of items) {
    if (it.priceBirr === null || !(it.priceBirr > 0)) continue; // never save a missing price
    const priceCents = toCents(it.priceBirr);
    const existing = await db.menuItem.findFirst({ where: { businessId, name: { equals: it.name, mode: "insensitive" } } });
    if (existing) {
      await db.menuItem.update({ where: { id: existing.id }, data: { priceCents, nameAm: it.nameAm ?? existing.nameAm, category: it.category, fastingFriendly: it.fastingFriendly } });
    } else {
      await db.menuItem.create({
        data: {
          businessId,
          name: it.name,
          nameAm: it.nameAm,
          category: it.category,
          priceCents,
          // Default cost floor: 60% of price, until the owner sets their own.
          costFloorCents: Math.round(priceCents * 0.6),
          fastingFriendly: it.fastingFriendly,
        },
      });
    }
    saved++;
  }
  await db.menuImport.update({ where: { id: importId }, data: { status: "SAVED", savedAt: new Date() } });
  return saved;
}

export const jobOwnerCallback: JobHandler = async (payload) => {
  const { business, member } = await loadOwner(payload);
  const data = String(payload.data);
  const chatId = String(payload.chatId);
  const messageId = payload.messageId ? Number(payload.messageId) : null;
  const [kind, id, action] = data.split(":");

  if (kind === "hr") {
    const conv = await db.conversation.findUnique({ where: { id }, include: { customer: true } });
    if (!conv || conv.businessId !== business.id) throw new PermanentError("Conversation not found");
    await setFlow(member.telegramUserId ?? chatId, { kind: "owner_reply", conversationId: conv.id });
    await sendMessage(chatId, `Type your reply to ${conv.customer?.firstName ?? "the customer"} and I'll pass it on.`);
    return { flow: "owner_reply" };
  }

  if (kind === "mi" && action === "save") {
    const imp = await db.menuImport.findUnique({ where: { id } });
    if (!imp || imp.businessId !== business.id) throw new PermanentError("Menu import not found");
    const items = (imp.items ?? []) as unknown as MenuItemDraft[];
    if (items.some((i) => i.unclear.length > 0)) {
      await sendMessage(chatId, "Some items need checking first. Please use the dashboard link.");
      return { saved: 0 };
    }
    const saved = await saveMenuImport(business.id, imp.id, items);
    if (messageId) await editKeyboard(chatId, messageId);
    await sendMessage(chatId, `Saved ${saved} menu items. You can set cost floors and fasting flags in Setup.`);
    return { saved };
  }

  const { handleOwnerAction } = await import("@/lib/agents/manager/actions");
  return handleOwnerAction(business, member, { kind, id, action, chatId, messageId, telegramUserId: String(payload.telegramUserId) });
};

/** A customer wrote to the bot: flows in progress first, then the Concierge. */
export const jobCustomerMessage: JobHandler = async (payload) => {
  const business = await db.business.findUnique({ where: { id: String(payload.businessId) } });
  const customer = await db.customer.findUnique({ where: { id: String(payload.customerId) } });
  if (!business || !customer || customer.businessId !== business.id) return { skipped: "customer deleted" };
  const text = String(payload.text);
  const conv = await openConversation(business, customer);
  await logMessage(business, conv.id, "customer", text);

  const flow = await getFlow<{ kind: string; feedbackId?: string }>(customer.telegramUserId);
  if (flow?.kind === "rating_comment" && flow.feedbackId) {
    const fb = await db.feedback.update({ where: { id: flow.feedbackId }, data: { comment: text.slice(0, 1000) } });
    await setFlow(customer.telegramUserId, null);
    const { notifyOwner } = await import("@/lib/notify");
    await notifyOwner(business.id, `${customer.firstName ?? "The customer"} who rated ${fb.rating}/5 says: "${text.slice(0, 500)}"`, {
      keyboard: { inline_keyboard: [[{ text: `Reply to ${customer.firstName ?? "customer"}`, callback_data: `hr:${conv.id}` }]] },
      kind: "low_rating_comment",
    });
    await sendMessage(customer.telegramUserId, customer.language === "am" ? "እናመሰግናለን፣ ለባለቤቱ አስተላልፌያለሁ።" : "Thank you. I've passed that on to the owner.");
    return { comment: fb.id };
  }

  const { concierge } = await import("@/lib/agents/concierge");
  try {
    return await concierge(business, customer, conv, text);
  } catch (e) {
    if (!(e instanceof PermanentError)) throw e; // a timeout or a busy model: the job waits and retries
    // The model couldn't give a valid answer (twice): the owner answers instead, so the customer
    // isn't left waiting, and the developer is told.
    const { alertDeveloper } = await import("@/lib/alerts");
    const { gate } = await import("@/lib/runtime/policy");
    await alertDeveloper({ kind: "model_output", severity: "warning", businessId: business.id, message: e.message, dedupeKey: `model-output:concierge:${business.id}:${new Date().toISOString().slice(0, 13)}` });
    await gate({ business, capability: "handoff", actor: "concierge", input: { conversationId: conv.id, reason: "Buna couldn't answer this one" }, idempotencyKey: `handoff:failed:${conv.id}:${String(payload.messageId ?? text.slice(0, 40))}`, origin: "customer" });
    return { handedOff: conv.id, error: e.message };
  }
};
