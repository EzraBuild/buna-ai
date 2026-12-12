import { db, type Tx } from "@/lib/db";
import type { Business, Member } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { normalizeCode } from "@/lib/crypto";
import { businessNow, clockLabel, addisParts, dayTimeLabel } from "@/lib/time";
import { t } from "@/lib/telegram/messages";
import { offerWindowSchema, windowLabel, REDEEM_GRACE_MS } from "@/lib/attribution/offers";
import { enqueue } from "@/lib/jobs/queue";

/**
 * Staff redemption at the counter. A code is valid, unused and not expired, or it is refused
 * with the reason. The code row flips ISSUED -> REDEEMED in one conditional UPDATE inside a
 * transaction with the redemption insert, so a redemption can't be lost (both or neither) or
 * counted twice (the UPDATE matches once; redemptions.codeId and idempotencyKey are unique).
 */

export type RedeemOutcome =
  | { ok: true; message: string; redemptionId: string; replay: boolean; customerId: string | null }
  | { ok: false; message: string; reason: "unknown" | "used" | "expired" | "not_started" | "outside_window" | "not_staff" | "full" };

export const RATING_DELAY_MINUTES = Number(process.env.RATING_DELAY_MINUTES ?? 45);

const CARD_PATTERN = /^L-?(\d{4})$/i;

export async function staffRedeem(business: Business, member: Member, text: string, idempotencyKey: string): Promise<string> {
  const raw = text.trim();
  const card = CARD_PATTERN.exec(raw);
  if (card) {
    const { stampByCard } = await import("@/lib/retention/loyalty");
    return stampByCard(business, member, `L-${card[1]}`, idempotencyKey);
  }
  const code = normalizeCode(raw);
  if (code) {
    const res = await redeemCode(business, member, code, idempotencyKey);
    return res.message;
  }
  if (/^[A-Za-zሀ-፿]{3,20}$/.test(raw)) {
    const res = await redeemCodeWord(business, member, raw, idempotencyKey);
    return res.message;
  }
  return t(business.language, "redeemUnknown", { code: raw.slice(0, 20) });
}

export async function redeemCode(business: Business, member: Member, code: string, idempotencyKey: string, nowOverride?: Date): Promise<RedeemOutcome> {
  if (!member.active || member.businessId !== business.id) {
    return { ok: false, reason: "not_staff", message: t(business.language, "redeemNotStaff") };
  }
  const now = nowOverride ?? businessNow(business);
  const lang = business.language;

  // Retried delivery of the same staff message: answer the same way, change nothing.
  const replay = await db.redemption.findUnique({ where: { idempotencyKey }, include: { campaign: true, code: true } });
  if (replay) {
    return { ok: true, replay: true, redemptionId: replay.id, customerId: replay.customerId, message: t(lang, "redeemOk", { offer: replay.campaign.offerText ?? replay.campaign.name, code: replay.code?.code ?? code }) };
  }

  const row = await db.code.findUnique({ where: { businessId_code: { businessId: business.id, code } }, include: { campaign: true } });
  if (!row) return { ok: false, reason: "unknown", message: t(lang, "redeemUnknown", { code }) };

  if (row.status === "REDEEMED") {
    return { ok: false, reason: "used", message: t(lang, "redeemUsed", { time: row.redeemedAt ? dayTimeLabel(row.redeemedAt) : "earlier" }) };
  }
  if (row.status === "EXPIRED" || row.status === "VOID" || now.getTime() > row.expiresAt.getTime() + REDEEM_GRACE_MS) {
    return { ok: false, reason: "expired", message: t(lang, "redeemExpired", { time: dayTimeLabel(row.expiresAt) }) };
  }
  if (now.getTime() < row.validFrom.getTime()) {
    const w = offerWindowSchema.safeParse(row.campaign.window);
    const sameDay = addisParts(now).day === addisParts(row.validFrom).day;
    return sameDay && w.success
      ? { ok: false, reason: "outside_window", message: t(lang, "redeemOutsideWindow", { window: windowLabel(w.data) }) }
      : { ok: false, reason: "not_started", message: t(lang, "redeemNotStarted", { time: dayTimeLabel(row.validFrom) }) };
  }

  try {
    const result = await db.$transaction(async (tx) => {
      // One conditional UPDATE: unused, started and not expired, all checked by the database itself.
      const flipped = await tx.code.updateMany({
        where: { id: row.id, status: "ISSUED", redeemedAt: null, validFrom: { lte: now }, expiresAt: { gt: new Date(now.getTime() - REDEEM_GRACE_MS) } },
        data: { status: "REDEEMED", redeemedAt: now },
      });
      if (flipped.count !== 1) return null; // someone else redeemed it a moment ago, or it just expired
      const redemption = await tx.redemption.create({
        data: {
          businessId: business.id,
          campaignId: row.campaignId,
          codeId: row.id,
          customerId: row.customerId,
          memberId: member.id,
          platform: row.platform,
          costCents: row.campaign.unitCostCents,
          idempotencyKey,
          createdAt: now,
        },
      });
      const stamp = row.customerId ? await addVisitAndStamp(tx, business, row.customerId, member.id, redemption.id, now) : null;
      return { redemption, stamp };
    }, { maxWait: 20_000, timeout: 30_000 });
    if (!result) {
      const fresh = await db.code.findUnique({ where: { id: row.id } });
      if (fresh?.status !== "REDEEMED") return { ok: false, reason: "expired", message: t(lang, "redeemExpired", { time: dayTimeLabel(row.expiresAt) }) };
      return { ok: false, reason: "used", message: t(lang, "redeemUsed", { time: fresh.redeemedAt ? dayTimeLabel(fresh.redeemedAt) : "earlier" }) };
    }
    await afterRedemption(business, result.redemption.id, result.redemption.customerId, result.stamp?.rewardUnlocked ?? false);
    const offer = row.campaign.offerText ?? row.campaign.name;
    const message = result.stamp
      ? t(lang, "redeemOkStamp", { offer, code, stamps: result.stamp.stamps, goal: business.loyaltyStampsGoal })
      : t(lang, "redeemOk", { offer, code });
    return { ok: true, replay: false, redemptionId: result.redemption.id, customerId: row.customerId, message };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      // Unique codeId or idempotencyKey: this redemption already exists. Never count it twice.
      const existing = await db.redemption.findFirst({ where: { OR: [{ idempotencyKey }, { codeId: row.id }] } });
      if (existing?.idempotencyKey === idempotencyKey) {
        return { ok: true, replay: true, redemptionId: existing.id, customerId: existing.customerId, message: t(lang, "redeemOk", { offer: row.campaign.offerText ?? row.campaign.name, code }) };
      }
      return { ok: false, reason: "used", message: t(lang, "redeemUsed", { time: existing ? dayTimeLabel(existing.createdAt) : "earlier" }) };
    }
    throw e;
  }
}

/** TikTok code word said at the counter. Counted against the campaign's budget like a code. */
export async function redeemCodeWord(business: Business, member: Member, word: string, idempotencyKey: string, nowOverride?: Date): Promise<RedeemOutcome> {
  if (!member.active || member.businessId !== business.id) return { ok: false, reason: "not_staff", message: t(business.language, "redeemNotStaff") };
  const now = nowOverride ?? businessNow(business);
  const lang = business.language;
  const replay = await db.redemption.findUnique({ where: { idempotencyKey }, include: { campaign: true } });
  if (replay) return { ok: true, replay: true, redemptionId: replay.id, customerId: null, message: t(lang, "codeWordOk", { offer: replay.campaign.offerText ?? replay.campaign.name }) };

  const campaign = await db.campaign.findFirst({
    where: { businessId: business.id, codeWord: { equals: word.trim(), mode: "insensitive" }, status: { in: ["ACTIVE", "ENDED", "PAUSED"] } },
    orderBy: { endsAt: "desc" },
  });
  if (!campaign) return { ok: false, reason: "unknown", message: t(lang, "redeemUnknown", { code: word.trim() }) };
  if (campaign.status !== "ACTIVE" || now > campaign.endsAt) return { ok: false, reason: "expired", message: t(lang, "redeemExpired", { time: dayTimeLabel(campaign.endsAt) }) };
  const w = offerWindowSchema.safeParse(campaign.window);
  if (w.success) {
    const p = addisParts(now);
    const inWindow = w.data.days.includes(p.weekday) && p.hour >= w.data.startHour && (p.hour < w.data.endHour || (p.hour === w.data.endHour && p.minute <= 15));
    if (!inWindow) return { ok: false, reason: "outside_window", message: t(lang, "redeemOutsideWindow", { window: windowLabel(w.data) }) };
  }
  try {
    const created = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${campaign.id} FOR UPDATE`;
      const graceCutoff = new Date(now.getTime() - REDEEM_GRACE_MS);
      const [redeemed, outstanding] = await Promise.all([
        tx.redemption.count({ where: { campaignId: campaign.id } }),
        tx.code.count({ where: { campaignId: campaign.id, status: "ISSUED", expiresAt: { gt: graceCutoff } } }),
      ]);
      if ((redeemed + outstanding + 1) * campaign.unitCostCents > campaign.budgetCents) return null;
      return tx.redemption.create({
        data: { businessId: business.id, campaignId: campaign.id, memberId: member.id, platform: "TIKTOK", viaCodeWord: true, costCents: campaign.unitCostCents, idempotencyKey, createdAt: now },
      });
    });
    if (!created) return { ok: false, reason: "full", message: t(lang, "offerFull") };
    return { ok: true, replay: false, redemptionId: created.id, customerId: null, message: t(lang, "codeWordOk", { offer: campaign.offerText ?? campaign.name }) };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const existing = await db.redemption.findUnique({ where: { idempotencyKey } });
      if (existing) return { ok: true, replay: true, redemptionId: existing.id, customerId: null, message: t(lang, "codeWordOk", { offer: campaign.offerText ?? campaign.name }) };
    }
    throw e;
  }
}

/** Inside the redemption transaction: count the visit and add a loyalty stamp. */
async function addVisitAndStamp(tx: Tx, business: Business, customerId: string, memberId: string, redemptionId: string, now: Date) {
  await tx.customer.update({ where: { id: customerId }, data: { visits: { increment: 1 }, lastVisitAt: now } });
  const { addStampTx } = await import("@/lib/retention/loyalty");
  return addStampTx(tx, business, customerId, memberId, `stamp:${redemptionId}`, redemptionId);
}

async function afterRedemption(business: Business, redemptionId: string, customerId: string | null, rewardUnlocked: boolean) {
  if (!customerId) return;
  // Ask for a one-tap rating after the visit.
  await enqueue({
    type: "customer.askRating",
    key: `rating:${redemptionId}`,
    businessId: business.id,
    runAt: new Date(Date.now() + RATING_DELAY_MINUTES * 60_000),
    payload: { businessId: business.id, redemptionId },
  });
  if (rewardUnlocked) {
    await enqueue({ type: "customer.rewardUnlocked", key: `reward:${redemptionId}`, businessId: business.id, payload: { businessId: business.id, customerId } });
  }
}

export function formatClock(d: Date): string {
  const p = addisParts(d);
  return clockLabel(p.hour, p.minute);
}
