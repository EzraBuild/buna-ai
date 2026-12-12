import { priceNumber } from "@/lib/money";
import type { OfferSpec } from "@/lib/attribution/offers";

/**
 * "Never publish a wrong price or an invented offer."
 * 1. The Copywriter never writes a price or an offer's terms. It writes placeholders:
 *    {price:<itemId>}, {offer} and {link}; code fills them from the menu and the approved offer.
 * 2. Every final caption is then checked again here, before it can be approved or published.
 */

const PRICE_PATTERNS = [
  /(\d[\d,]*(?:\.\d{1,2})?)\s*(?:birr|br\b|etb|ብር)/gi,
  /(?:birr|etb|ብር)\s*(\d[\d,]*(?:\.\d{1,2})?)/gi,
];

/** Every amount written as money in the text, in cents. */
export function pricesInText(text: string): number[] {
  const out: number[] = [];
  for (const re of PRICE_PATTERNS) {
    for (const m of text.matchAll(re)) out.push(Math.round(Number(m[1].replace(/,/g, "")) * 100));
  }
  return out;
}

const OFFER_WORDS = [
  /\b\d{1,2}\s?%/i,
  /\bper\s?cent\b/i,
  /\bfree\b/i,
  /\b2\s?[-‑–]?\s?for\s?[-‑–]?\s?1\b/i,
  /\btwo[- ]for[- ]one\b/i,
  /\bbuy\s+one\b/i,
  /\bdiscount/i,
  /\bhalf[- ]price\b/i,
  /\bbogo\b/i,
  /ቅናሽ/,
  /በነጻ/,
  /ነጻ/,
  /2\s?በ\s?1/,
];

export type CaptionCheck = { ok: boolean; errors: string[] };

/**
 * Checks a final caption: every money amount must be an allowed price, and offer language
 * may only appear when the post carries an approved offer (and must match its terms).
 */
export function checkCaption(caption: string, opts: { allowedCents: number[]; offer: OfferSpec | null; offerText?: string | null; maxLength?: number }): CaptionCheck {
  const errors: string[] = [];
  if (/\{(price|offer|link)[^}]*\}/.test(caption)) errors.push("A placeholder wasn't filled in.");
  const allowed = new Set(opts.allowedCents);
  for (const cents of pricesInText(caption)) {
    if (!allowed.has(cents)) errors.push(`The caption states ${priceNumber(cents)} birr, which isn't a menu or offer price.`);
  }
  // Strip the code-written offer text before looking for offer language the model may have added.
  const withoutOffer = opts.offerText ? caption.split(opts.offerText).join(" ") : caption;
  const offerLanguage = OFFER_WORDS.filter((re) => re.test(withoutOffer));
  if (!opts.offer && offerLanguage.length) {
    errors.push(`The caption talks about an offer ("${withoutOffer.match(offerLanguage[0])?.[0]}"), but this post has no approved offer.`);
  }
  if (opts.offer) {
    for (const m of withoutOffer.matchAll(/\b(\d{1,2})\s?%/g)) {
      if (opts.offer.type !== "DISCOUNT" || Number(m[1]) !== opts.offer.discountPercent) errors.push(`The caption mentions ${m[1]}%, which isn't the approved offer.`);
    }
    if (opts.offer.type !== "TWO_FOR_ONE" && /\b2\s?[-‑–]?\s?for\s?[-‑–]?\s?1\b|two[- ]for[- ]one|2\s?በ\s?1/i.test(withoutOffer)) errors.push("The caption mentions 2-for-1, which isn't the approved offer.");
    if (opts.offer.type !== "FREE_ADDON" && /\bfree\b|በነጻ/i.test(withoutOffer)) errors.push("The caption mentions something free, which isn't the approved offer.");
  }
  if (opts.maxLength && caption.length > opts.maxLength) errors.push(`The caption is ${caption.length} characters; the limit here is ${opts.maxLength}.`);
  return { ok: errors.length === 0, errors };
}

export type FillContext = {
  prices: Record<string, number>; // itemId -> cents (from the menu)
  offerText: string | null; // from evaluateOffer, in the post's language
  link: string | null;
};

/** Replace placeholders with exact values. Unknown item ids are left in place so the check fails. */
export function fillPlaceholders(template: string, ctx: FillContext): { text: string; usedItemIds: string[] } {
  const used: string[] = [];
  let text = template.replace(/\{price:([A-Za-z0-9_-]+)\}/g, (all, id: string) => {
    if (ctx.prices[id] === undefined) return all;
    used.push(id);
    return `${priceNumber(ctx.prices[id])} birr`;
  });
  if (ctx.offerText) text = text.replace(/\{offer\}/g, ctx.offerText);
  if (ctx.link) text = text.replace(/\{link\}/g, ctx.link);
  else text = text.replace(/\s*\{link\}/g, "");
  return { text, usedItemIds: used };
}

/** Amharic posts must be written in Ethiopic script (not transliterated Latin). */
export function isEthiopicScript(text: string): boolean {
  const letters = text.replace(/[\s\d\p{P}\p{S}]/gu, "");
  if (letters.length === 0) return false;
  const ethiopic = (letters.match(/[ሀ-፿ᎀ-᎟ⶀ-⷟]/g) ?? []).length;
  return ethiopic / letters.length >= 0.6;
}

export const CAPTION_LIMITS: Record<string, number> = {
  TELEGRAM: 1024, // photo caption
  FACEBOOK: 5000,
  INSTAGRAM: 2200,
  TIKTOK: 4000, // photo post description
};
