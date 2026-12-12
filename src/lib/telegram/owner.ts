import type { Business, Member } from "@/generated/prisma/client";
import type { TgCallback, TgMessage } from "@/lib/telegram/types";
import { answerCallback, sendMessage, sendTyping } from "@/lib/telegram/api";
import { enqueue } from "@/lib/jobs/queue";
import { t } from "@/lib/telegram/messages";

/**
 * The owner talks to the Manager. Slow work (Gemini) goes to the job queue so the
 * webhook answers fast; the job replies in the same chat.
 */
export async function handleOwnerMessage(business: Business, member: Member, msg: TgMessage, updateKey: string): Promise<void> {
  const chatId = String(msg.chat.id);
  const text = (msg.text ?? msg.caption ?? "").trim();

  if (msg.photo && msg.photo.length > 0) {
    const largest = msg.photo[msg.photo.length - 1];
    await enqueue({
      type: "menu.import",
      key: `menu-import:${updateKey}`,
      businessId: business.id,
      payload: { businessId: business.id, chatId, fileId: largest.file_id, source: "photo", caption: text || null },
    });
    await sendMessage(chatId, "Got your menu photo. I'm reading it now and will send you the items to check.");
    return;
  }

  if (msg.voice || msg.audio) {
    const file = msg.voice ?? msg.audio!;
    await enqueue({
      type: "owner.voice",
      key: `owner-voice:${updateKey}`,
      businessId: business.id,
      payload: { businessId: business.id, chatId, memberId: member.id, fileId: file.file_id, mimeType: file.mime_type ?? "audio/ogg" },
    });
    await sendMessage(chatId, "Listening to your voice note…");
    return;
  }

  if (!text) return;

  if (text === "/help" || text === "/start") {
    await sendMessage(chatId, t(business.language, "help"));
    return;
  }

  // Everything else goes to the Manager (hiring chat, notes, questions, commands). "typing…" first.
  await sendTyping(chatId);
  await enqueue({
    type: "owner.message",
    key: `owner-msg:${updateKey}`,
    businessId: business.id,
    payload: { businessId: business.id, memberId: member.id, chatId, text, messageId: msg.message_id },
  });
}

/** Returns true if the callback was an owner action and has been handled. */
export async function handleOwnerCallback(business: Business, member: Member, cb: TgCallback, data: string, updateKey: string): Promise<boolean> {
  const [kind] = data.split(":");
  const ownerKinds = new Set(["ap", "post", "bk", "rv", "hr", "lvl", "kit", "mi", "plan", "goal", "gr"]);
  if (!ownerKinds.has(kind)) return false;
  await enqueue({
    type: "owner.callback",
    key: `owner-cb:${updateKey}`,
    businessId: business.id,
    payload: {
      businessId: business.id,
      memberId: member.id,
      telegramUserId: String(cb.from.id),
      data,
      chatId: cb.message ? String(cb.message.chat.id) : String(cb.from.id),
      messageId: cb.message?.message_id ?? null,
    },
  });
  await answerCallback(cb.id, "Working on it…");
  return true;
}
