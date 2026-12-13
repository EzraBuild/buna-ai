import { db } from "@/lib/db";
import { notifyOwner } from "@/lib/notify";
import { enqueue } from "@/lib/jobs/queue";
import { evaluateOffer, offerSpecSchema, maxRedemptionsFor } from "@/lib/attribution/offers";
import { appUrl } from "@/lib/env";
import { postImageUrl } from "@/lib/content/image-url";
import { birr } from "@/lib/money";
import type { Platform } from "@/generated/prisma/client";

/**
 * Edge cases from DESIGN.md "Edge cases and failure modes":
 * - An item sells out or a price changes: pause or regenerate every scheduled post that
 *   mentions it, and show the owner any published posts with the old price.
 * - A platform connection is revoked: take it out of the plan and turn its posts into kits.
 */

const PENDING = ["DRAFT", "PENDING_APPROVAL", "APPROVED"] as const;

export async function onMenuChanged(businessId: string, itemId: string | null): Promise<{ paused: number; regenerating: number; stalePublished: number; campaignsPaused: number }> {
  const menu = await db.menuItem.findMany({ where: { businessId } });
  const byId = new Map(menu.map((m) => [m.id, m]));
  const posts = await db.post.findMany({
    where: { businessId, status: { in: [...PENDING, "PUBLISHED"] }, ...(itemId ? { menuItemIds: { has: itemId } } : {}) },
  });

  let paused = 0;
  let regenerating = 0;
  const stale: string[] = [];
  for (const post of posts) {
    const shown = (post.pricesShown ?? {}) as Record<string, number>;
    const soldOut = post.menuItemIds.filter((id) => !byId.get(id)?.available || !byId.has(id));
    const priceChanged = Object.entries(shown).filter(([id, cents]) => byId.has(id) && byId.get(id)!.priceCents !== cents);
    if (soldOut.length === 0 && priceChanged.length === 0) continue;

    if (post.status === "PUBLISHED") {
      stale.push(`${post.platform.toLowerCase()}: ${post.caption.slice(0, 60)}${post.externalUrl ? ` (${post.externalUrl})` : ""}`);
      continue;
    }
    if (soldOut.length > 0) {
      const names = soldOut.map((id) => byId.get(id)?.name ?? "a removed item").join(", ");
      await db.post.update({ where: { id: post.id }, data: { status: "PAUSED", lastError: `${names} is sold out or removed` } });
      paused++;
    } else {
      await db.post.update({ where: { id: post.id }, data: { status: "DRAFT", lastError: "Price changed: regenerating" } });
      await enqueue({ type: "post.regenerate", key: `regen:${post.id}:${Date.now()}`, businessId, payload: { businessId, postId: post.id } });
      regenerating++;
    }
  }

  // Running offers on a changed item are re-checked in code.
  let campaignsPaused = 0;
  const campaigns = await db.campaign.findMany({ where: { businessId, status: "ACTIVE" } });
  for (const c of campaigns) {
    const spec = offerSpecSchema.safeParse(c.offer);
    if (!spec.success) continue;
    if (itemId && spec.data.itemId !== itemId && spec.data.freeItemId !== itemId) continue;
    const ev = evaluateOffer(spec.data, menu);
    if (!ev.ok) {
      await db.campaign.update({ where: { id: c.id }, data: { status: "PAUSED" } });
      campaignsPaused++;
      await notifyOwner(businessId, `I've paused the offer "${c.offerText ?? c.name}": ${ev.errors.join(" ")}\nCodes already issued still work.`, { kind: "offer_paused" });
    } else if (ev.unitCostCents !== c.unitCostCents) {
      await db.campaign.update({
        where: { id: c.id },
        data: { unitCostCents: ev.unitCostCents, offerText: ev.offerText, maxRedemptions: maxRedemptionsFor(c.budgetCents, ev.unitCostCents) },
      });
    }
  }

  if (paused || regenerating || stale.length) {
    const lines = [
      paused ? `Paused ${paused} scheduled post${paused === 1 ? "" : "s"} that mention a sold-out item.` : null,
      regenerating ? `Rewriting ${regenerating} scheduled post${regenerating === 1 ? "" : "s"} with the new price. They'll need your OK again.` : null,
      stale.length ? `These published posts show the old price. Please edit or delete them:\n${stale.map((s) => `• ${s}`).join("\n")}` : null,
    ].filter(Boolean);
    await notifyOwner(businessId, `Menu change: ${lines.join("\n")}`, { kind: "menu_change" });
  }
  return { paused, regenerating, stalePublished: stale.length, campaignsPaused };
}

export async function onPlatformLost(businessId: string, platform: Platform, reason: string): Promise<number> {
  const posts = await db.post.findMany({ where: { businessId, platform, status: { in: [...PENDING] } } });
  for (const post of posts) {
    await db.post.update({ where: { id: post.id }, data: { status: "KIT", lastError: `${platform} unavailable: ${reason}` } });
    await db.postKit.create({
      data: { businessId, postId: post.id, reason: `${platform} unavailable: ${reason}`, caption: post.caption, imageUrl: postImageUrl(post.id, "png") },
    });
  }
  const goal = await db.goal.findFirst({ where: { businessId, status: "ACTIVE" } });
  await db.boardItem.create({
    data: {
      businessId,
      goalId: goal?.id,
      fromAgent: "runtime",
      kind: "INSIGHT",
      title: `${platform} connection lost`,
      body: `${platform} can't be used (${reason}). ${posts.length} scheduled post(s) became ready-to-post kits. Move future posts to the other platforms.`,
      data: { platform, reason, kits: posts.length, trigger: "PLATFORM_LOST" },
    },
  });
  const name = platform === "TIKTOK" ? "TikTok" : platform.charAt(0) + platform.slice(1).toLowerCase();
  await notifyOwner(businessId, `${name} isn't connected any more (${reason}). ${posts.length ? `${posts.length} scheduled post(s) will come to you as ready-to-post kits. ` : ""}I'll move upcoming posts to your other platforms.`, {
    keyboard: { inline_keyboard: [[{ text: `Reconnect ${name}`, url: `${appUrl()}/app/setup#platforms` }]] },
    kind: "platform_lost",
  });
  return posts.length;
}

export function describeBudget(cents: number): string {
  return birr(cents);
}
