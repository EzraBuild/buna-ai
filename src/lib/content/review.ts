import { db } from "@/lib/db";
import type { Business, Member, Post } from "@/generated/prisma/client";
import { sendMessage, sendPhoto, editKeyboard } from "@/lib/telegram/api";
import { ownerChatIds, notifyOwner } from "@/lib/notify";
import { renderPng, type ImageSpec } from "@/lib/content/render";
import { checkCaption } from "@/lib/content/guards";
import { offerSpecSchema, evaluateOffer } from "@/lib/attribution/offers";
import { setFlow } from "@/lib/telegram/context";
import { dayTimeLabel } from "@/lib/time";
import { log } from "@/lib/log";

/**
 * At level 1 the owner approves, edits or skips each post; at level 2 Buna posts at the
 * scheduled time unless they edit or skip; at level 3 posts go out and are reported in the brief.
 * After 10 posts in a row approved without edits, Buna suggests the next level.
 */

export const LEVEL_UP_STREAK = 10;

const platformName = (p: string) => (p === "TIKTOK" ? "TikTok" : p.charAt(0) + p.slice(1).toLowerCase());

export async function sendForReview(business: Business, groupId: string): Promise<void> {
  const posts = await db.post.findMany({ where: { groupId, businessId: business.id }, orderBy: { platform: "asc" } });
  if (posts.length === 0) return;
  const main = posts.find((p) => p.platform === "TELEGRAM") ?? posts.find((p) => p.platform === "INSTAGRAM") ?? posts[0];
  const header = `Post for ${dayTimeLabel(main.scheduledAt)} on ${posts.map((p) => platformName(p.platform)).join(", ")}${business.autonomyLevel === 2 ? `\nI'll post it then unless you edit or skip it.` : ""}`;
  const body = `${header}\n\n${main.caption}`;
  const keyboard = {
    inline_keyboard: [
      [
        { text: "Approve", callback_data: `post:${groupId}:a`, style: "success" as const },
        { text: "Edit", callback_data: `post:${groupId}:e` },
        { text: "Skip", callback_data: `post:${groupId}:s` },
      ],
    ],
  };
  const chats = await ownerChatIds(business.id);
  if (chats.length === 0) {
    await db.alert.create({ data: { businessId: business.id, kind: "post_review", severity: "info", message: `A post for ${dayTimeLabel(main.scheduledAt)} is waiting for your OK in Post studio.` } });
    return;
  }
  let png: Buffer | null = null;
  try {
    png = main.image ? await renderPng(main.image as unknown as ImageSpec) : null;
  } catch (e) {
    log.error("review.preview_render_failed", { error: e });
  }
  for (const chat of chats) {
    if (png && body.length <= 1024) await sendPhoto(chat, { data: png, filename: "preview.png" }, body, { keyboard });
    else {
      if (png) await sendPhoto(chat, { data: png, filename: "preview.png" }, header);
      await sendMessage(chat, body, { keyboard });
    }
  }
}

async function bumpStreak(business: Business, approvedWithoutEdit: boolean): Promise<void> {
  if (!approvedWithoutEdit) {
    await db.business.update({ where: { id: business.id }, data: { approvedStreak: 0 } });
    return;
  }
  const b = await db.business.update({ where: { id: business.id }, data: { approvedStreak: { increment: 1 } } });
  if (b.approvedStreak >= LEVEL_UP_STREAK && b.autonomyLevel < 3 && (!b.levelUpSuggestedAt || b.approvedStreak % LEVEL_UP_STREAK === 0)) {
    await db.business.update({ where: { id: b.id }, data: { levelUpSuggestedAt: new Date() } });
    const next = b.autonomyLevel + 1;
    await notifyOwner(
      b.id,
      `You've approved ${b.approvedStreak} posts in a row without edits. Want me to move to level ${next} (${next === 2 ? "Trusted: I post on time if you haven't answered" : "Autopilot: routine and notable work, reported in the brief"})? Important actions will still wait for you.`,
      { keyboard: { inline_keyboard: [[{ text: `Yes, level ${next}`, callback_data: `lvl:${next}:y` }, { text: "Not yet", callback_data: `lvl:${next}:n` }]] }, kind: "level_up" },
    );
  }
}

export async function approvePosts(business: Business, groupId: string): Promise<number> {
  const posts = await db.post.findMany({ where: { groupId, businessId: business.id, status: { in: ["PENDING_APPROVAL", "DRAFT"] } } });
  if (posts.length === 0) return 0;
  await db.post.updateMany({ where: { id: { in: posts.map((p) => p.id) } }, data: { status: "APPROVED", approvedAt: new Date() } });
  // A post already due has a publish job backing off while it waited for this OK: it goes out
  // at the next tick instead of after the back-off. (Jobs exist only for due posts.)
  await db.job.updateMany({ where: { idempotencyKey: { in: posts.map((p) => `publish:${p.id}`) }, status: "PENDING" }, data: { runAt: new Date() } });
  await bumpStreak(business, !posts.some((p) => p.edited));
  return posts.length;
}

export async function skipPosts(business: Business, groupId: string): Promise<number> {
  const res = await db.post.updateMany({ where: { groupId, businessId: business.id, status: { in: ["PENDING_APPROVAL", "DRAFT", "APPROVED", "PAUSED"] } }, data: { status: "SKIPPED" } });
  if (res.count) await bumpStreak(business, false);
  return res.count;
}

export async function handlePostDecision(business: Business, member: Member, groupId: string, action: string, chatId: string, messageId: number | null) {
  if (messageId) await editKeyboard(chatId, messageId).catch(() => {});
  if (action === "a") {
    const n = await approvePosts(business, groupId);
    return sendMessage(chatId, n ? "Approved. It'll go out on time." : "That post was already handled.");
  }
  if (action === "s") {
    const n = await skipPosts(business, groupId);
    return sendMessage(chatId, n ? "Skipped. I won't post it." : "That post was already handled.");
  }
  if (action === "e") {
    await setFlow(member.telegramUserId ?? chatId, { kind: "post_edit", groupId });
    return sendMessage(chatId, "Send me the new text. I'll keep the exact prices, the offer and the claim link.");
  }
  return null;
}

/** The owner's edited text replaces the caption on every platform, after the same checks. */
export async function applyOwnerEdit(business: Business, groupId: string, text: string): Promise<{ ok: boolean; message: string }> {
  const posts = await db.post.findMany({ where: { groupId, businessId: business.id, status: { in: ["PENDING_APPROVAL", "DRAFT", "APPROVED"] } }, include: { campaign: true } });
  if (posts.length === 0) return { ok: false, message: "That post can't be edited any more." };
  const menu = await db.menuItem.findMany({ where: { businessId: business.id } });
  const camp = posts[0].campaign;
  const offer = camp ? (offerSpecSchema.safeParse(camp.offer).data ?? null) : null;
  const ev = offer ? evaluateOffer(offer, menu) : null;
  const allowed = new Set<number>(Object.values((posts[0].pricesShown ?? {}) as Record<string, number>));
  if (ev?.ok) allowed.add(ev.customerPaysCents);
  const offerText = ev?.ok ? (posts[0].language === "am" ? ev.offerTextAm : ev.offerText) : null;
  const check = checkCaption(text, { allowedCents: [...allowed], offer, offerText });
  if (!check.ok) {
    return { ok: false, message: `I can't use that text yet: ${check.errors.join(" ")} If a price changed, update the menu in Setup first.` };
  }
  for (const p of posts) {
    // Keep the code-written parts: the offer, the claim link and the hashtags.
    const original = p.caption;
    const tail = original
      .split("\n")
      .filter((line) => (offerText && line.includes(offerText)) || /t\.me\/|link in bio|ሊንክ|^#/.test(line.trim()))
      .join("\n");
    const caption = `${text.trim()}${tail && !text.includes(tail) ? `\n\n${tail}` : ""}`;
    await db.post.update({ where: { id: p.id }, data: { caption, edited: true, status: "PENDING_APPROVAL" } });
  }
  await db.voiceExample.create({ data: { businessId: business.id, text: text.slice(0, 2000), language: posts[0].language, source: "OWNER_EDIT" } });
  await db.business.update({ where: { id: business.id }, data: { approvedStreak: 0 } });
  await sendForReview(business, groupId);
  return { ok: true, message: "Updated. Here it is again." };
}

export function groupStatus(posts: Post[]): string {
  const s = new Set(posts.map((p) => p.status));
  return s.size === 1 ? [...s][0] : "MIXED";
}
