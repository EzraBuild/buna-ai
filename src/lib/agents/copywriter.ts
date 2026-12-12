import { z } from "zod";
import { db } from "@/lib/db";
import type { Business, Campaign, MenuItem, PlanTask, Post } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { runAgent } from "@/lib/ai/run";
import { contextBlock, todayContext } from "@/lib/agents/context";
import { checkCaption, fillPlaceholders, isEthiopicScript, CAPTION_LIMITS } from "@/lib/content/guards";
import { evaluateOffer, offerSpecSchema, windowLabel, type OfferSpec } from "@/lib/attribution/offers";
import { RetryableError, PermanentError } from "@/lib/jobs/queue";
import { addisDayKey, slotForHour, addisParts, dbDate } from "@/lib/time";
import { botUsername } from "@/lib/telegram/api";
import { buildImageSpec, fitOrReturn } from "@/lib/agents/designer";
import { shortId } from "@/lib/crypto";
import { env } from "@/lib/env";

/**
 * The Copywriter writes each platform's version in English or Amharic, plus TikTok filming
 * briefs. It never writes a price or an offer: it uses placeholders that code fills from the
 * menu and the approved offer, and every caption is checked before anyone sees it.
 */

export const COPY_PROMPT_VERSION = "copywriter.post@v4";
export const BRIEF_PROMPT_VERSION = "copywriter.filming@v1";

const versionSchema = z.object({
  platform: z.enum(["FACEBOOK", "INSTAGRAM", "TIKTOK", "TELEGRAM"]),
  caption: z.string().describe("The caption with placeholders: {price:<itemId>} for prices, {offer} for the offer, {link} where the claim link goes. No hashtags here."),
  hashtags: z.array(z.string()).describe("Without #; none for Telegram"),
});

const copySchema = z.object({
  versions: z.array(versionSchema),
  headline: z.string().describe("Image headline: English max 30 characters, Amharic max 20. No prices."),
  subline: z.string().describe("Image subline: English max 70 characters, Amharic max 48. No prices."),
});

const SYSTEM = `You are the Copywriter on Buna's team: you write social posts for a café in Addis Ababa.
Write one version per requested platform, in the requested language ("am" = Amharic in Ethiopic script, never Latin letters; "en" = English).
Strict rules (code rejects the post otherwise):
- Never write a price or an amount of money. Use {price:<itemId>} with an id from CONTEXT_JSON.menu.
- Never invent an offer, discount, free item or "2-for-1". If the post has an offer, write {offer} where it goes; code inserts the exact approved terms. If there is no offer, don't mention deals at all.
- Write {link} once in Facebook and Instagram captions where the "get your code" link goes (only if there is an offer).
- Telegram: max 700 characters, no hashtags. Instagram: 3 to 6 hashtags. TikTok: short and punchy, 3 to 5 hashtags. Facebook: 0 to 3 hashtags.
- On a fasting day, only mention fasting-friendly items, and never meat, dairy or eggs.
- Sound like the owner's voice examples: same warmth, length and emoji habits. End with a clear call to action.`;

type Draft = z.infer<typeof copySchema>;

export function claimLinkFor(platform: string, startParam: string | null, codeWord: string | null, lang: "en" | "am"): string | null {
  if (!startParam) return null;
  const url = `t.me/${botUsername()}?start=${startParam}`;
  if (platform === "TIKTOK") return lang === "am" ? `ኮዱን ከባዮ ሊንክ ያግኙ${codeWord ? ` ወይም ቆጣሪው ላይ "${codeWord}" ይበሉ` : ""}` : `Get your code from the link in bio${codeWord ? `, or say "${codeWord}" at the counter` : ""}`;
  return lang === "am" ? `ኮድዎን እዚህ ያግኙ: ${url}` : `Get your code: ${url}`;
}

function hashtagLine(tags: string[], platform: string): string {
  const limit = platform === "INSTAGRAM" ? 6 : platform === "TIKTOK" ? 5 : platform === "FACEBOOK" ? 3 : 0;
  const clean = tags
    .map((t) => t.replace(/^#/, "").replace(/[^\p{L}\p{N}_]/gu, ""))
    .filter(Boolean)
    .slice(0, limit);
  return clean.length ? `\n\n${clean.map((t) => `#${t}`).join(" ")}` : "";
}

export type BuiltCaption = { platform: string; caption: string; errors: string[] };

/** Fill placeholders, add the platform's link and hashtags, then check everything. */
export function buildCaptions(input: {
  draft: Draft;
  platforms: string[];
  lang: "en" | "am";
  menu: MenuItem[];
  featured: string[];
  offer: OfferSpec | null;
  offerText: string | null;
  links: Record<string, string | null>; // platform -> start param
  codeWord: string | null;
  fasting: boolean;
}): BuiltCaption[] {
  const prices = Object.fromEntries(input.menu.map((m) => [m.id, m.priceCents]));
  const ev = input.offer ? evaluateOffer(input.offer, input.menu) : null;
  const allowed = new Set<number>(input.featured.map((id) => prices[id]).filter((x) => x !== undefined));
  if (ev?.ok) {
    allowed.add(ev.customerPaysCents);
    for (const c of Object.values(ev.pricesShown)) allowed.add(c);
  }
  return input.platforms.map((platform) => {
    const v = input.draft.versions.find((x) => x.platform === platform);
    if (!v) return { platform, caption: "", errors: [`No ${platform} version was written.`] };
    const link = platform === "TELEGRAM" ? null : claimLinkFor(platform, input.links[platform] ?? null, input.codeWord, input.lang);
    const filled = fillPlaceholders(v.caption, { prices, offerText: input.offerText, link });
    let caption = filled.text.trim();
    if (input.offerText && !caption.includes(input.offerText)) caption = `${caption}\n\n${input.offerText}`;
    if (link && !caption.includes(link)) caption = `${caption}\n\n${link}`;
    caption += hashtagLine(v.hashtags, platform);
    const errors = [...checkCaption(caption, { allowedCents: [...allowed], offer: input.offer, offerText: input.offerText, maxLength: platform === "TELEGRAM" ? 1000 : CAPTION_LIMITS[platform] }).errors];
    for (const id of filled.usedItemIds) if (!input.featured.includes(id)) errors.push(`The caption prices an item that isn't featured (${id}).`);
    if (input.lang === "am" && !isEthiopicScript(v.caption.replace(/\{[^}]+\}/g, ""))) errors.push("The Amharic version must be written in Ethiopic script.");
    if (input.fasting) {
      const nonFasting = input.menu.filter((m) => !m.fastingFriendly && new RegExp(`\\b${m.name.split(" ")[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(caption));
      if (nonFasting.length) errors.push(`It's a fasting day, but the caption mentions ${nonFasting.map((m) => m.name).join(", ")}.`);
    }
    return { platform, caption, errors };
  });
}

async function write(business: Business, task: PlanTask, ctx: Record<string, unknown>, fix?: string[]): Promise<{ draft: Draft; runId: string }> {
  const { output, runId } = await runAgent({
    agent: "copywriter",
    purpose: "draft_post",
    promptVersion: COPY_PROMPT_VERSION,
    businessId: business.id,
    goalId: task.goalId,
    planId: task.planId,
    system: SYSTEM,
    prompt: ["TASK: draft_post", contextBlock(ctx), fix?.length ? `FIX THESE PROBLEMS FROM YOUR LAST DRAFT:\n${fix.map((f) => `- ${f}`).join("\n")}` : ""].filter(Boolean).join("\n\n"),
    schema: copySchema,
    temperature: 0.7,
    inputs: { taskId: task.id, platforms: ctx.platforms },
  });
  return { draft: output, runId };
}

export type CopyInput = { id: string; goalId: string; planId: string; due: Date; inputs: unknown };

/** Write and check the copy for one post (all platforms). No posts are created here. */
export async function generateCopy(business: Business, task: CopyInput) {
  const inputs = task.inputs as { platforms?: string[]; postType?: string; timeSlot?: string; menuItemIds?: string[]; brief?: string; language?: "en" | "am"; campaignKey?: string };
  const menu = await db.menuItem.findMany({ where: { businessId: business.id } });
  const featured = (inputs.menuItemIds ?? []).filter((id) => menu.some((m) => m.id === id && m.available));
  const campaign = inputs.campaignKey ? await db.campaign.findFirst({ where: { goalId: task.goalId, planKey: inputs.campaignKey, status: { in: ["ACTIVE", "PAUSED"] } } }) : null;
  if (inputs.postType === "OFFER" && (!campaign || campaign.status !== "ACTIVE")) throw new PermanentError("The offer for this post isn't running (it wasn't approved or it was paused).");
  const offer = campaign ? (offerSpecSchema.safeParse(campaign.offer).data ?? null) : null;
  const lang = inputs.language ?? business.language;
  const ev = offer ? evaluateOffer(offer, menu) : null;
  const offerText = ev?.ok ? (lang === "am" ? ev.offerTextAm : ev.offerText) : null;
  const day = addisDayKey(task.due);
  const cal = await db.calendarDay.findMany({ where: { date: dbDate(day), OR: [{ businessId: null }, { businessId: business.id }] } });
  const fasting = cal.some((c) => c.kind === "FASTING");
  const holdout = await db.dailyStat.findFirst({ where: { businessId: business.id, date: dbDate(day), holdoutDay: true } });
  const platforms = (inputs.platforms ?? []).filter(Boolean);
  const links: Record<string, string | null> = {};
  if (campaign) {
    const ls = await db.offerLink.findMany({ where: { campaignId: campaign.id, postId: null } });
    for (const p of platforms) links[p] = ls.find((l) => l.platform === p)?.startParam ?? null;
  }
  const voice = await db.voiceExample.findMany({ where: { businessId: business.id }, orderBy: { createdAt: "desc" }, take: 8 });
  const ctx = {
    cafe: business.name,
    language: lang,
    today: todayContext(business),
    publishAt: { date: day, slot: inputs.timeSlot ?? slotForHour(addisParts(task.due).hour) },
    postType: inputs.postType,
    platforms,
    brief: inputs.brief,
    fastingDay: fasting,
    holidays: cal.filter((c) => c.kind === "HOLIDAY").map((c) => c.name),
    offer: campaign && offerText ? { placeholder: "{offer}", meaning: offerText, when: windowLabel(campaign.window as never) } : null,
    menu: menu.filter((m) => featured.includes(m.id) || m.pinned).map((m) => ({ id: m.id, name: m.name, nameAm: m.nameAm, fastingFriendly: m.fastingFriendly, featured: featured.includes(m.id) })),
    voiceExamples: voice.map((v) => v.text),
  };
  const asTask = task as unknown as PlanTask;
  let attempt = await write(business, asTask, ctx);
  let built = buildCaptions({ draft: attempt.draft, platforms, lang, menu, featured, offer, offerText, links, codeWord: campaign?.codeWord ?? null, fasting });
  let problems = built.flatMap((b) => b.errors.map((e) => `${b.platform}: ${e}`));
  let attempts = 1;
  if (problems.length) {
    attempt = await write(business, asTask, ctx, problems);
    built = buildCaptions({ draft: attempt.draft, platforms, lang, menu, featured, offer, offerText, links, codeWord: campaign?.codeWord ?? null, fasting });
    problems = built.flatMap((b) => b.errors.map((e) => `${b.platform}: ${e}`));
    attempts = 2;
  }
  await db.agentStep.create({ data: { runId: attempt.runId, idx: 200, kind: "validation", name: problems.length ? "copy_checks_failed" : "copy_checks_passed", data: { problems } } });
  return { built, draft: attempt.draft, runId: attempt.runId, problems, attempts, campaign, offer, offerText, ev, featured, lang, menu, fasting, holdout: Boolean(holdout), platforms, inputs, voice: voice.map((v) => v.text) };
}

export async function runCopyTask(business: Business, task: PlanTask): Promise<Record<string, unknown>> {
  if (task.capability === "filming_brief") return writeFilmingBrief(business, task);
  const existing = await db.post.findFirst({ where: { planTaskId: task.id } });
  if (existing) return { groupId: existing.groupId, reused: true }; // idempotent: already drafted
  const inputs0 = task.inputs as { postType?: string };
  const day0 = addisDayKey(task.due);
  const holdout0 = await db.dailyStat.findFirst({ where: { businessId: business.id, date: dbDate(day0), holdoutDay: true } });
  if (holdout0 && inputs0.postType === "OFFER") return { skipped: "holdout day" };
  const g = await generateCopy(business, task);
  if (g.problems.length) throw new RetryableError(`Copy failed its checks twice: ${g.problems.slice(0, 3).join("; ")}`);
  const { built, featured, lang, menu, campaign, offerText, ev, platforms, inputs } = g;
  const attempt = { draft: g.draft, runId: g.runId };

  // The Designer: build the image and check the text fits; a headline that doesn't fit goes back.
  const groupId = shortId(10);
  const fitted = await fitOrReturn(business, task, attempt.draft.headline, attempt.draft.subline, lang, featured, menu);
  const pricesShown = Object.fromEntries(featured.map((id) => [id, menu.find((m) => m.id === id)!.priceCents]));
  if (ev?.ok) Object.assign(pricesShown, ev.pricesShown);
  const level = business.autonomyLevel;
  for (const b of built) {
    const image = buildImageSpec({ business, platform: b.platform, lang, headline: fitted.headline, subline: fitted.subline, featured, menu, offerText, codeWord: campaign?.codeWord ?? null, postType: inputs.postType ?? "NEW_ITEM", when: task.due });
    await db.post.create({
      data: {
        businessId: business.id,
        goalId: task.goalId,
        campaignId: campaign?.id ?? null,
        planTaskId: task.id,
        groupId,
        platform: b.platform as Post["platform"],
        postType: (inputs.postType ?? "NEW_ITEM") as Post["postType"],
        timeSlot: (inputs.timeSlot ?? slotForHour(addisParts(task.due).hour)) as Post["timeSlot"],
        language: lang,
        caption: b.caption,
        originalCaption: b.caption,
        menuItemIds: featured,
        pricesShown: pricesShown as Prisma.InputJsonValue,
        image: image as unknown as Prisma.InputJsonValue,
        scheduledAt: task.due,
        status: level === 3 ? "APPROVED" : "PENDING_APPROVAL",
        approvedAt: level === 3 ? new Date() : null,
        promptVersion: COPY_PROMPT_VERSION,
        agentRunId: attempt.runId,
      },
    });
  }
  const { sendForReview } = await import("@/lib/content/review");
  if (level < 3) await sendForReview(business, groupId);
  return { groupId, platforms, level };
}

const filmingSchema = z.object({
  hook: z.string().describe("The first 2 seconds: what to show and say"),
  shots: z.array(z.object({ shot: z.string(), seconds: z.number().int() })).describe("Exactly three shots"),
  caption: z.string().describe("TikTok caption with placeholders; no prices or offers written out"),
  hashtags: z.array(z.string()),
});

async function writeFilmingBrief(business: Business, task: PlanTask): Promise<Record<string, unknown>> {
  const existing = await db.post.findFirst({ where: { planTaskId: task.id } });
  if (existing) return { postId: existing.id, reused: true };
  const inputs = task.inputs as { menuItemIds?: string[]; brief?: string; language?: "en" | "am"; campaignKey?: string; postType?: string };
  const menu = await db.menuItem.findMany({ where: { businessId: business.id } });
  const featured = (inputs.menuItemIds ?? []).filter((id) => menu.some((m) => m.id === id && m.available));
  const campaign = inputs.campaignKey ? await db.campaign.findFirst({ where: { goalId: task.goalId, planKey: inputs.campaignKey, status: "ACTIVE" } }) : null;
  const offer = campaign ? (offerSpecSchema.safeParse(campaign.offer).data ?? null) : null;
  const lang = inputs.language ?? business.language;
  const ev = offer ? evaluateOffer(offer, menu) : null;
  const offerText = ev?.ok ? (lang === "am" ? ev.offerTextAm : ev.offerText) : null;
  const { output, runId } = await runAgent({
    agent: "copywriter",
    purpose: "filming_brief",
    promptVersion: BRIEF_PROMPT_VERSION,
    businessId: business.id,
    goalId: task.goalId,
    planId: task.planId,
    system: `${SYSTEM}\nNow write a TikTok filming brief the owner can shoot on a phone in 10 minutes in the real café: a hook, exactly three shots, and a caption. Real food, real place, no staged claims.`,
    prompt: ["TASK: filming_brief", contextBlock({ cafe: business.name, language: lang, brief: inputs.brief, offer: offerText ? { placeholder: "{offer}", meaning: offerText } : null, menu: menu.filter((m) => featured.includes(m.id)).map((m) => ({ id: m.id, name: m.name, nameAm: m.nameAm })) })].join("\n\n"),
    schema: filmingSchema,
    temperature: 0.8,
    inputs: { taskId: task.id },
  });
  const links: Record<string, string | null> = {};
  if (campaign) links.TIKTOK = (await db.offerLink.findFirst({ where: { campaignId: campaign.id, platform: "TIKTOK" } }))?.startParam ?? null;
  const [built] = buildCaptions({ draft: { versions: [{ platform: "TIKTOK", caption: output.caption, hashtags: output.hashtags }], headline: "", subline: "" }, platforms: ["TIKTOK"], lang, menu, featured, offer, offerText, links, codeWord: campaign?.codeWord ?? null, fasting: false });
  if (built.errors.length) throw new RetryableError(`Filming brief caption failed checks: ${built.errors.join("; ")}`);
  const post = await db.post.create({
    data: {
      businessId: business.id,
      goalId: task.goalId,
      campaignId: campaign?.id ?? null,
      planTaskId: task.id,
      groupId: shortId(10),
      platform: "TIKTOK",
      postType: (inputs.postType ?? "BEHIND_THE_SCENES") as Post["postType"],
      timeSlot: slotForHour(addisParts(task.due).hour),
      language: lang,
      caption: built.caption,
      originalCaption: built.caption,
      menuItemIds: featured,
      filmingBrief: { hook: output.hook, shots: output.shots.slice(0, 3), codeWord: campaign?.codeWord ?? null } as Prisma.InputJsonValue,
      scheduledAt: task.due,
      status: "KIT",
      promptVersion: BRIEF_PROMPT_VERSION,
      agentRunId: runId,
    },
  });
  const { notifyOwner } = await import("@/lib/notify");
  await notifyOwner(
    business.id,
    `🎬 TikTok filming brief for ${addisDayKey(task.due)}\nHook: ${output.hook}\n${output.shots
      .slice(0, 3)
      .map((s, i) => `${i + 1}. ${s.shot} (${s.seconds}s)`)
      .join("\n")}\n\nCaption:\n${built.caption}${campaign?.codeWord ? `\n\nCode word staff accept: ${campaign.codeWord}` : ""}`,
    { kind: "filming_brief" },
  );
  return { postId: post.id };
}

/** A short message to every opted-in customer about a running offer (no prices written by the model). */
export async function writeBroadcast(business: Business, task: PlanTask, campaign: Campaign): Promise<string> {
  const { output } = await runAgent({
    agent: "copywriter",
    purpose: "broadcast",
    promptVersion: "copywriter.broadcast@v1",
    businessId: business.id,
    goalId: task.goalId,
    system: `${SYSTEM}\nNow write a short Telegram message (max 300 characters) to customers who opted in to offers. Code appends the exact offer and a "Get my code" button, so don't describe the offer's terms.`,
    prompt: ["TASK: broadcast", contextBlock({ cafe: business.name, language: business.language, brief: (task.inputs as { brief?: string }).brief, campaign: campaign.name })].join("\n\n"),
    schema: z.object({ text: z.string() }),
    temperature: 0.7,
  });
  const check = checkCaption(output.text, { allowedCents: [], offer: null });
  if (!check.ok) throw new RetryableError(`Broadcast text failed checks: ${check.errors.join("; ")}`);
  return output.text.slice(0, 600);
}

export function botLinkHint(): string {
  return env().TELEGRAM_BOT_USERNAME ? `@${botUsername()}` : "our Telegram bot";
}
