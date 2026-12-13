import { db } from "@/lib/db";
import type { Business } from "@/generated/prisma/client";
import { appUrl } from "@/lib/env";
import { postImageUrl } from "@/lib/content/image-url";
import { ownerChatIds, notifyOwner } from "@/lib/notify";
import { renderPng, type ImageSpec } from "@/lib/content/render";
import { sendPhoto, sendMessage } from "@/lib/telegram/api";

/**
 * Fallback kits: if a platform's API isn't available (or a post failed 3 times), the post
 * comes to the owner as a ready-to-post kit with the image and caption, to post by hand.
 */
export async function makeKit(business: Business, postId: string, reason: string): Promise<void> {
  const post = await db.post.update({ where: { id: postId }, data: { status: "KIT" } });
  const kit = await db.postKit.create({ data: { businessId: business.id, postId, reason, caption: post.caption, imageUrl: postImageUrl(post.id, "png") } });
  const label = (p: string) => (p === "TIKTOK" ? "TikTok" : p.charAt(0) + p.slice(1).toLowerCase());
  const name = label(post.platform);
  const { addisParts, clockLabel } = await import("@/lib/time");
  const at = addisParts(post.scheduledAt);
  const siblings = await db.post.findMany({ where: { groupId: post.groupId, NOT: { id: post.id } } });
  const out = siblings.filter((p) => p.status === "PUBLISHED").map((p) => label(p.platform));
  const others = out.length ? `\n${out.join(", ")} went out as planned.` : "";
  await notifyOwner(business.id, `Your ${name} post didn't go out at ${clockLabel(at.hour, at.minute)}.\n${reason}${others}`, {
    keyboard: {
      inline_keyboard: [
        [{ text: `Reconnect ${name}`, url: `${appUrl()}/app/setup#platforms` }],
        [{ text: "Get the post to share by hand", callback_data: `kit:${kit.id}` }],
      ],
    },
    kind: "publish_failed",
  });
}

export async function sendKit(business: Business, kitId: string, chatId: string): Promise<{ sent: boolean }> {
  const kit = await db.postKit.findUnique({ where: { id: kitId }, include: { post: true } });
  if (!kit || kit.businessId !== business.id) {
    await sendMessage(chatId, "That kit isn't available any more.");
    return { sent: false };
  }
  const png = kit.post.image ? await renderPng(kit.post.image as unknown as ImageSpec) : null;
  if (png) await sendPhoto(chatId, { data: png, filename: `${kit.postId}.png` }, "Save this image and post it with the caption below.");
  await sendMessage(chatId, kit.caption, { disablePreview: true });
  await db.postKit.update({ where: { id: kit.id }, data: { deliveredAt: new Date() } });
  void ownerChatIds;
  void notifyOwner;
  return { sent: true };
}
