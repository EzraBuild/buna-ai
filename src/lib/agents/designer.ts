import { z } from "zod";
import { db } from "@/lib/db";
import type { Business, MenuItem, PlanTask } from "@/generated/prisma/client";
import { runAgent } from "@/lib/ai/run";
import { fitErrors, type ImageSpec } from "@/lib/content/render";
import { priceNumber } from "@/lib/money";
import { addisParts, shortDate, weekdayName } from "@/lib/time";
import { ethiopianLabel } from "@/lib/calendar/ethiopian";
import { botUsername } from "@/lib/telegram/api";
import { env } from "@/lib/env";

/**
 * The Designer turns a post into a branded image in each platform's size (1080x1350 feed,
 * 1080x1920 TikTok). Prices and the offer badge come from code. If the Copywriter's headline
 * doesn't fit the template, the Designer returns it (a RETURN on the board) and the Copywriter
 * shortens it.
 */

export const SHORTEN_PROMPT_VERSION = "copywriter.shorten@v1";

const TEMPLATE_FOR: Record<string, ImageSpec["template"]> = {
  OFFER: "offer",
  EVENT: "event",
  HOLIDAY: "holiday",
  NEW_ITEM: "item",
  FASTING: "item",
  BEHIND_THE_SCENES: "brand",
};

export function buildImageSpec(i: {
  business: Business;
  platform: string;
  lang: "en" | "am";
  headline: string;
  subline: string | null;
  featured: string[];
  menu: MenuItem[];
  offerText: string | null;
  codeWord: string | null;
  postType: string;
  when: Date;
}): ImageSpec {
  const brand = (i.business.brand ?? {}) as { primary?: string; secondary?: string; accent?: string };
  const item = i.menu.find((m) => m.id === i.featured[0]);
  const p = addisParts(i.when);
  const bot = env().TELEGRAM_BOT_USERNAME ? `@${botUsername()}` : "our Telegram bot";
  const footer = i.offerText
    ? i.platform === "TIKTOK" && i.codeWord
      ? i.lang === "am"
        ? `ቆጣሪው ላይ "${i.codeWord}" ይበሉ`
        : `Say "${i.codeWord}" at the counter`
      : i.lang === "am"
        ? `ኮድዎን በቴሌግራም ያግኙ: ${bot}`
        : `Get your code in Telegram: ${bot}`
    : (i.business.address ?? null);
  return {
    template: TEMPLATE_FOR[i.postType] ?? "item",
    size: i.platform === "TIKTOK" ? "story" : "feed",
    lang: i.lang,
    headline: i.headline,
    subline: i.subline,
    itemName: item ? (i.lang === "am" && item.nameAm ? item.nameAm : item.name) : null,
    priceText: item ? `${priceNumber(item.priceCents)} ${i.lang === "am" ? "ብር" : "birr"}` : null,
    badge: i.offerText,
    footer,
    dateLine: `${weekdayName(i.when, i.lang).slice(0, i.lang === "am" ? 4 : 3)}, ${shortDate(i.when)} · ${ethiopianLabel(p.year, p.month, p.day, i.lang)}`,
    cafe: i.business.name,
    brand: { primary: brand.primary ?? "#6B3E26", secondary: brand.secondary ?? "#F4E9DC", accent: brand.accent ?? "#D9A441" },
  };
}

const shortenSchema = z.object({ headline: z.string(), subline: z.string() });

/** Check the text fits; if not, return it to the Copywriter once, then fall back to the item name. */
export async function fitOrReturn(business: Business, task: PlanTask, headline: string, subline: string, lang: "en" | "am", featured: string[], menu: MenuItem[]) {
  let errors = fitErrors({ headline, subline, size: "feed" });
  if (errors.length === 0) return { headline, subline, returned: false };
  await db.boardItem.create({
    data: {
      businessId: business.id,
      goalId: task.goalId,
      fromAgent: "designer",
      toAgent: "copywriter",
      kind: "RETURN",
      title: `${lang === "am" ? "Amharic" : "English"} image text too long for the template`,
      body: `${errors.join(" ")} Headline: "${headline}"`,
      data: { taskId: task.id, headline, subline },
      status: "ACTED",
      resolution: "Copywriter shortened it",
    },
  });
  const { output } = await runAgent({
    agent: "copywriter",
    purpose: "shorten",
    promptVersion: SHORTEN_PROMPT_VERSION,
    businessId: business.id,
    goalId: task.goalId,
    system: "You shorten image text for a café's social post. Keep the meaning and the language (Amharic stays in Ethiopic script). No prices.",
    prompt: `TASK: shorten\nLimits: headline max ${lang === "am" ? 20 : 30} characters, subline max ${lang === "am" ? 48 : 70}.\nHeadline: ${headline}\nSubline: ${subline}`,
    schema: shortenSchema,
    temperature: 0.3,
  });
  errors = fitErrors({ headline: output.headline, subline: output.subline, size: "feed" });
  if (errors.length === 0) return { headline: output.headline, subline: output.subline, returned: true };
  const item = menu.find((m) => m.id === featured[0]);
  const fallback = (lang === "am" ? item?.nameAm : item?.name) ?? business.name;
  return { headline: fallback.slice(0, lang === "am" ? 20 : 30), subline: null as unknown as string, returned: true };
}
