import { db } from "@/lib/db";
import type { Business, Post } from "@/generated/prisma/client";
import { renderPng, type ImageSpec } from "@/lib/content/render";
import { checkCaption, CAPTION_LIMITS } from "@/lib/content/guards";
import { offerSpecSchema, evaluateOffer } from "@/lib/attribution/offers";
import { sendPhoto, deepLink, TelegramError } from "@/lib/telegram/api";
import { businessNow, addisDayKey, dbDate } from "@/lib/time";
import { shortId } from "@/lib/crypto";
import { RetryableError, DeferError } from "@/lib/jobs/queue";
import { RetryLaterError } from "@/lib/http";
import type { JobHandler } from "@/lib/jobs/runner";
import { gate } from "@/lib/runtime/policy";

/**
 * Publishing. publishChecks() runs inside the policy gate right before anything goes out:
 * the post must be in the approved plan, approved (or level 2 and due), priced exactly as the
 * menu says today, and for a running offer. A post that fails 3 times becomes a ready-to-post kit.
 */

export const MAX_PUBLISH_ATTEMPTS = 3;

type Publisher = (business: Business, post: Post) => Promise<{ externalId: string; url: string | null }>;
let publisherOverride: Partial<Record<Post["platform"], Publisher>> | null = null;
/** The simulator stands in for Meta and TikTok (like the recording transport does for Telegram). */
export function setPlatformPublishers(p: Partial<Record<Post["platform"], Publisher>> | null): void {
  publisherOverride = p;
}

/** PLATFORM_SANDBOX=1: Facebook, Instagram and TikTok posts are "published" to a sandbox (no Meta/TikTok keys). */
const sandboxPublisher: Publisher = async (_b, post) => ({ externalId: `sandbox_${post.platform.toLowerCase()}_${post.id}`, url: null });

export async function publishChecks(business: Business, postId: string): Promise<string[]> {
  const post = await db.post.findUnique({ where: { id: postId }, include: { campaign: true } });
  if (!post || post.businessId !== business.id) return ["Post not found."];
  const errors: string[] = [];
  const now = businessNow(business);
  const approved = post.status === "APPROVED" || (post.status === "PENDING_APPROVAL" && business.autonomyLevel >= 2 && post.scheduledAt <= now);
  if (!approved) errors.push(post.status === "PENDING_APPROVAL" ? "The owner hasn't approved this post." : `The post is ${post.status.toLowerCase()}.`);
  if (post.goalId) {
    const goal = await db.goal.findUnique({ where: { id: post.goalId } });
    if (!goal || goal.status !== "ACTIVE") errors.push("The post's goal isn't active.");
  }
  if (post.planTaskId) {
    const task = await db.planTask.findUnique({ where: { id: post.planTaskId }, include: { plan: true } });
    if (!task || task.plan.status !== "ACTIVE") errors.push("The post isn't in the plan that's running now.");
  }
  if (post.postType === "OFFER") {
    const holdout = await db.dailyStat.findFirst({ where: { businessId: business.id, date: dbDate(addisDayKey(now)), holdoutDay: true } });
    if (holdout) errors.push("Today is a holdout day: no offer posts.");
  }
  const menu = await db.menuItem.findMany({ where: { businessId: business.id } });
  const byId = new Map(menu.map((m) => [m.id, m]));
  for (const id of post.menuItemIds) {
    const m = byId.get(id);
    if (!m) errors.push("The post features an item that's no longer on the menu.");
    else if (!m.available) errors.push(`${m.name} is sold out.`);
  }
  const shown = (post.pricesShown ?? {}) as Record<string, number>;
  for (const [id, cents] of Object.entries(shown)) {
    const m = byId.get(id);
    if (m && m.priceCents !== cents) errors.push(`${m.name} now costs ${m.priceCents / 100} birr, but the post shows ${cents / 100} birr.`);
  }
  const offer = post.campaign ? (offerSpecSchema.safeParse(post.campaign.offer).data ?? null) : null;
  if (post.campaign && post.campaign.status !== "ACTIVE") errors.push("The post's offer isn't running.");
  if (post.campaign && post.campaign.endsAt < now) errors.push("The post's offer has ended.");
  const ev = offer ? evaluateOffer(offer, menu) : null;
  const allowed = new Set<number>(Object.values(shown));
  if (ev?.ok) allowed.add(ev.customerPaysCents);
  const offerText = ev?.ok ? (post.language === "am" ? ev.offerTextAm : ev.offerText) : null;
  errors.push(...checkCaption(post.caption, { allowedCents: [...allowed], offer, offerText, maxLength: post.platform === "TELEGRAM" ? 1024 : CAPTION_LIMITS[post.platform] }).errors);
  if (post.platform === "TELEGRAM" && !business.telegramChannelId) {
    // Not an error: it becomes a kit. Same for platforms without a connection.
  }
  return errors;
}

async function platformStatus(business: Business, platform: Post["platform"]): Promise<"api" | "kit"> {
  if (platform === "TELEGRAM") return business.telegramChannelId ? "api" : "kit";
  const a = await db.platformAccount.findUnique({ where: { businessId_platform: { businessId: business.id, platform } } });
  return a?.status === "CONNECTED" ? "api" : "kit";
}

export async function publishPost(business: Business, postId: string): Promise<Record<string, unknown>> {
  const post = await db.post.findUniqueOrThrow({ where: { id: postId }, include: { campaign: true } });
  if (post.status === "PUBLISHED") return { already: true, externalId: post.externalId };
  await db.post.update({ where: { id: post.id }, data: { status: "PUBLISHING", publishAttempts: { increment: 1 } } });

  if ((await platformStatus(business, post.platform)) === "kit") {
    const { makeKit } = await import("@/lib/content/kits");
    await makeKit(business, post.id, post.platform === "TELEGRAM" ? "The bot isn't an admin of your Telegram channel" : `${post.platform} isn't connected, so here it is to post by hand`);
    return { kit: true };
  }

  try {
    let result: { externalId: string; url: string | null };
    const sandbox = process.env.PLATFORM_SANDBOX === "1" && post.platform !== "TELEGRAM" ? sandboxPublisher : null;
    const override = publisherOverride?.[post.platform] ?? sandbox;
    const publish = async (): Promise<{ externalId: string; url: string | null }> => {
      if (override) return override(business, post);
      if (post.platform === "TELEGRAM") return publishTelegram(business, post);
      if (post.platform === "FACEBOOK") return (await import("@/lib/platforms/meta")).publishFacebook(business, post);
      if (post.platform === "INSTAGRAM") return (await import("@/lib/platforms/meta")).publishInstagram(business, post);
      return (await import("@/lib/platforms/tiktok")).uploadPhotoDraft(business, post);
    };
    if (post.platform === "TELEGRAM") {
      result = await publish(); // the channel post goes through the outbox inside sendPhoto
    } else {
      // At most once: a publish that may have happened (a timeout, a 5xx) is never repeated.
      const { once } = await import("@/lib/outbox");
      const sent = await once(`publish:${post.id}`, { businessId: business.id, kind: `publish.${post.platform.toLowerCase()}`, target: post.platform }, async () => {
        const r = await publish();
        return { externalId: r.externalId, result: r };
      });
      if (sent.uncertain) return publishUncertain(business, post);
      result = sent.result ?? { externalId: sent.externalId ?? "", url: null };
    }
    await db.post.update({ where: { id: post.id }, data: { status: "PUBLISHED", publishedAt: businessNow(business), externalId: result.externalId, externalUrl: result.url, lastError: null } });
    return { published: true, ...result };
  } catch (e) {
    return handlePublishFailure(business, post, e);
  }
}

/** The platform may or may not have the post: the owner checks before posting it by hand. */
async function publishUncertain(business: Business, post: Post): Promise<Record<string, unknown>> {
  const name = post.platform === "TIKTOK" ? "TikTok" : post.platform.charAt(0) + post.platform.slice(1).toLowerCase();
  await db.post.update({ where: { id: post.id }, data: { lastError: `${name} didn't confirm the post` } });
  const { makeKit } = await import("@/lib/content/kits");
  await makeKit(business, post.id, `${name} didn't confirm whether this post went out. Check your ${name} first, and post this by hand only if it isn't there.`);
  return { uncertain: true, kit: true };
}

async function handlePublishFailure(business: Business, post: Post, e: unknown): Promise<never> {
  const message = e instanceof Error ? e.message : String(e);
  // A rate limit or an open breaker isn't a failed attempt: the post waits and the job tries later.
  if (e instanceof DeferError || e instanceof RetryLaterError) {
    await db.post.update({ where: { id: post.id }, data: { status: "APPROVED", publishAttempts: { decrement: 1 }, lastError: message.slice(0, 500) } });
    throw e;
  }
  const { MetaError, markExpired } = await import("@/lib/platforms/meta");
  const { TikTokError } = await import("@/lib/platforms/tiktok");
  const { makeKit } = await import("@/lib/content/kits");
  const attempts = post.publishAttempts + 1;
  const auth = (e instanceof MetaError && e.isAuth) || (e instanceof TikTokError && e.isAuth) || (e instanceof TelegramError && (e.code === 403 || /not enough rights|chat not found/i.test(e.description)));
  const noRetry = auth || (e instanceof TikTokError && e.useKit);
  if (noRetry || attempts >= MAX_PUBLISH_ATTEMPTS) {
    await db.post.update({ where: { id: post.id }, data: { lastError: message.slice(0, 500) } });
    await makeKit(business, post.id, friendlyReason(post.platform, e));
    const { alertDeveloper } = await import("@/lib/alerts");
    await alertDeveloper({ kind: "publish_failed", message: `${post.platform} post ${post.id} for ${business.name} became a kit: ${message.slice(0, 300)}`, businessId: business.id, dedupeKey: `publish-failed:${post.id}` });
    if (auth && post.platform !== "TELEGRAM") await markExpired(business.id, post.platform, message);
    if (auth && post.platform === "TELEGRAM") {
      await db.business.update({ where: { id: business.id }, data: { telegramChannelId: null } });
      await db.platformAccount.updateMany({ where: { businessId: business.id, platform: "TELEGRAM" }, data: { status: "REVOKED", lastError: message.slice(0, 300) } });
    }
    // Throwing makes the gate record FAILED; the kit is already with the owner.
    throw new Error(`Turned into a kit: ${message}`);
  }
  await db.post.update({ where: { id: post.id }, data: { status: "APPROVED", lastError: message.slice(0, 500) } });
  throw new RetryableError(`Publish attempt ${attempts} failed: ${message}`, 2 * 60_000);
}

function friendlyReason(platform: string, e: unknown): string {
  const name = platform === "TIKTOK" ? "TikTok" : platform.charAt(0) + platform.slice(1).toLowerCase();
  const msg = e instanceof Error ? e.message : String(e);
  if (/190|expired|invalid.*token|access_token_invalid/i.test(msg)) return `${name} says your connection has expired.`;
  if (/too_many_pending|limit/i.test(msg)) return `${name} allows only a few drafts a day, and today's are used.`;
  if (/url_ownership_unverified/i.test(msg)) return `${name} hasn't verified the image address yet.`;
  return `${name} didn't accept the post (${msg.slice(0, 120)}).`;
}

async function publishTelegram(business: Business, post: Post & { campaign: { id: string; shortCode: string } | null }): Promise<{ externalId: string; url: string | null }> {
  const png = await renderPng(post.image as unknown as ImageSpec);
  let keyboard: { inline_keyboard: { text: string; url: string }[][] } | undefined;
  if (post.campaign) {
    // One tracked link per Telegram post, so opens and claims are counted per post.
    const existing = await db.offerLink.findFirst({ where: { postId: post.id } });
    const link =
      existing ??
      (await db.offerLink.create({ data: { businessId: business.id, campaignId: post.campaign.id, postId: post.id, platform: "TELEGRAM", startParam: `tg_${post.campaign.shortCode}_${shortId(5)}` } }));
    keyboard = { inline_keyboard: [[{ text: post.language === "am" ? "ኮዴን ስጠኝ" : "Get my code", url: deepLink(link.startParam) }]] };
  }
  const sent = await sendPhoto(business.telegramChannelId!, { data: png, filename: `${post.id}.png` }, post.caption, { keyboard });
  const channel = business.telegramChannelTitle;
  return { externalId: String(sent.message_id), url: channel && /^@/.test(channel) ? `https://t.me/${channel.slice(1)}/${sent.message_id}` : null };
}

/** The tick queues this when a post is due. Level 1 posts wait for the owner (and are skipped if they never answer). */
export const jobPublishPost: JobHandler = async (payload) => {
  const post = await db.post.findUnique({ where: { id: String(payload.postId) }, include: { business: true } });
  if (!post) return { skipped: "deleted" };
  const business = post.business;
  const now = businessNow(business);
  if (!["APPROVED", "PENDING_APPROVAL"].includes(post.status)) return { skipped: post.status };
  if (post.status === "PENDING_APPROVAL" && business.autonomyLevel === 1) {
    if (now.getTime() - post.scheduledAt.getTime() > 3 * 3_600_000) {
      await db.post.update({ where: { id: post.id }, data: { status: "SKIPPED", lastError: "Not approved in time" } });
      return { skipped: "not approved in time" };
    }
    // Still waiting for the owner: look again in 10 minutes.
    throw new DeferError("Waiting for the owner's OK", 10 * 60_000);
  }
  const res = await gate({ business, capability: "publish_post", actor: "runtime", input: { postId: post.id }, idempotencyKey: `publish:${post.id}`, goalId: post.goalId, origin: "runtime" });
  if (res.decision === "REFUSED") {
    // A refused publish never fails silently: pause it and say why.
    await db.post.update({ where: { id: post.id }, data: { status: "PAUSED", lastError: res.reason.slice(0, 500) } });
    const { notifyOwner } = await import("@/lib/notify");
    await notifyOwner(business.id, `I held back a ${post.platform.toLowerCase()} post: ${res.reason}`, { kind: "publish_refused" });
  }
  return res;
};

export const jobRegeneratePost: JobHandler = async (payload) => {
  const post = await db.post.findUnique({ where: { id: String(payload.postId) }, include: { business: true } });
  if (!post || !post.planTaskId) return { skipped: true };
  const task = await db.planTask.findUnique({ where: { id: post.planTaskId } });
  if (!task) return { skipped: true };
  // Drop the old drafts of this content and write it again with today's prices.
  await db.post.deleteMany({ where: { groupId: post.groupId, status: { in: ["DRAFT", "PENDING_APPROVAL", "APPROVED", "PAUSED"] } } });
  const { runCopyTask } = await import("@/lib/agents/copywriter");
  return runCopyTask(post.business, task);
};
