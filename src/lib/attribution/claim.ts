import { db } from "@/lib/db";
import type { Business, Campaign, Customer } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { randomCode } from "@/lib/crypto";
import { businessNow } from "@/lib/time";
import { seedFrom } from "@/lib/learning/thompson";
import { nextWindowOccurrence, occurrenceLabel, untilLabel, offerWindowSchema, REDEEM_GRACE_MS } from "@/lib/attribution/offers";

/**
 * Claiming an offer from a tracked link. Rules (DESIGN.md "Measurement"):
 * - one code per Telegram account per campaign,
 * - codes expire when the offer window ends,
 * - codes are random and unique, checked against the database,
 * - a claim reserves budget, so redeemed + outstanding codes can never cost more than the campaign budget.
 */

/** Claims on one campaign queue on its row lock; give a burst room to wait instead of failing. */
const TX_OPTS = { maxWait: 20_000, timeout: 30_000 };

export type ClaimResult =
  | { kind: "issued" | "existing"; code: string; offerText: string; when: string; until: string; campaign: Campaign }
  | { kind: "already_redeemed"; campaign: Campaign }
  | { kind: "ended" | "paused" | "full" | "not_found"; campaign?: Campaign };

export type TelegramUserLike = { id: number | string; first_name?: string; language_code?: string };

export async function upsertCustomer(business: Business, user: TelegramUserLike, opts: { isTest?: boolean } = {}): Promise<Customer> {
  const telegramUserId = String(user.id);
  const existing = await db.customer.findUnique({ where: { businessId_telegramUserId: { businessId: business.id, telegramUserId } } });
  if (existing) {
    if (user.first_name && existing.firstName !== user.first_name) {
      return db.customer.update({ where: { id: existing.id }, data: { firstName: user.first_name } });
    }
    return existing;
  }
  try {
    return await db.customer.create({
      data: {
        businessId: business.id,
        telegramUserId,
        firstName: user.first_name ?? null,
        language: user.language_code?.startsWith("am") ? "am" : "en",
        // A stable draw per café and Telegram account (uniform, reproducible in the simulator).
        holdout: (seedFrom(`${business.name}|${telegramUserId}`) % 10_000) / 100 < business.holdoutPercent,
        isTest: opts.isTest ?? false,
        firstSeenAt: businessNow(business),
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return db.customer.findUniqueOrThrow({ where: { businessId_telegramUserId: { businessId: business.id, telegramUserId } } });
    }
    throw e;
  }
}

export async function claimOffer(business: Business, customer: Customer, startParam: string, nowOverride?: Date): Promise<ClaimResult> {
  const link = await db.offerLink.findUnique({ where: { startParam }, include: { campaign: true } });
  if (!link || link.businessId !== business.id) return { kind: "not_found" };
  await db.offerLink.update({ where: { id: link.id }, data: { opens: { increment: 1 } } });
  return claimCampaign(business, customer, link.campaign, { offerLinkId: link.id, platform: link.platform }, nowOverride);
}

export async function claimCampaign(
  business: Business,
  customer: Customer,
  campaign: Campaign,
  source: { offerLinkId: string | null; platform: "FACEBOOK" | "INSTAGRAM" | "TIKTOK" | "TELEGRAM" },
  nowOverride?: Date,
): Promise<ClaimResult> {
  const now = nowOverride ?? businessNow(business);
  if (campaign.status === "PAUSED") return { kind: "paused", campaign };
  if (campaign.status !== "ACTIVE" || now >= campaign.endsAt) return { kind: "ended", campaign };
  const window = offerWindowSchema.safeParse(campaign.window);
  if (!window.success || !campaign.offerText) return { kind: "ended", campaign };
  const occ = nextWindowOccurrence(window.data, now, campaign);
  if (!occ) return { kind: "ended", campaign };

  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        // Serialise claims on this campaign so the budget check can't race.
        await tx.$queryRaw`SELECT id FROM campaigns WHERE id = ${campaign.id} FOR UPDATE`;

        const existing = await tx.code.findUnique({ where: { campaignId_customerId: { campaignId: campaign.id, customerId: customer.id } } });
        if (existing?.status === "REDEEMED") return { kind: "already_redeemed" as const, campaign };
        if (existing && existing.status === "ISSUED" && existing.expiresAt.getTime() + REDEEM_GRACE_MS > now.getTime()) {
          const o = { start: existing.validFrom, end: existing.expiresAt };
          return { kind: "existing" as const, code: existing.code, offerText: campaign.offerText!, when: occurrenceLabel(o, now), until: untilLabel(o, now), campaign };
        }

        // Budget: redeemed + live outstanding codes, including this one, must fit.
        const graceCutoff = new Date(now.getTime() - REDEEM_GRACE_MS);
        const [redeemed, outstanding] = await Promise.all([
          tx.redemption.count({ where: { campaignId: campaign.id } }),
          tx.code.count({ where: { campaignId: campaign.id, status: "ISSUED", expiresAt: { gt: graceCutoff }, NOT: existing ? { id: existing.id } : undefined } }),
        ]);
        if ((redeemed + outstanding + 1) * campaign.unitCostCents > campaign.budgetCents) return { kind: "full" as const, campaign };

        const code = randomCode();
        if (existing) {
          // Their earlier code expired unused: same row, new code for the next window (still one per campaign).
          await tx.code.update({
            where: { id: existing.id },
            data: { code, status: "ISSUED", issuedAt: now, validFrom: occ.start, expiresAt: occ.end, offerLinkId: source.offerLinkId, platform: source.platform },
          });
        } else {
          await tx.code.create({
            data: {
              businessId: business.id,
              campaignId: campaign.id,
              customerId: customer.id,
              offerLinkId: source.offerLinkId,
              platform: source.platform,
              code,
              issuedAt: now,
              validFrom: occ.start,
              expiresAt: occ.end,
            },
          });
        }
        return { kind: "issued" as const, code, offerText: campaign.offerText!, when: occurrenceLabel(occ, now), until: untilLabel(occ, now), campaign };
      }, TX_OPTS);
    } catch (e) {
      // A random code collided with another code at this business: try a new one.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        const target = String((e.meta as { target?: unknown } | undefined)?.target ?? "");
        if (target.includes("code") && !target.includes("customer")) continue;
        // Two taps at once for the same customer: the other one won; read it back.
        const again = await db.code.findUnique({ where: { campaignId_customerId: { campaignId: campaign.id, customerId: customer.id } } });
        if (again) {
          const o = { start: again.validFrom, end: again.expiresAt };
          return again.status === "REDEEMED"
            ? { kind: "already_redeemed", campaign }
            : { kind: "existing", code: again.code, offerText: campaign.offerText!, when: occurrenceLabel(o, now), until: untilLabel(o, now), campaign };
        }
        continue;
      }
      throw e;
    }
  }
  throw new Error("Could not issue a unique code after 5 attempts.");
}

/** Codes past their window (plus grace) become EXPIRED, which frees their budget reservation. */
export async function expireCodes(business: Business): Promise<number> {
  const cutoff = new Date(businessNow(business).getTime() - REDEEM_GRACE_MS);
  const res = await db.code.updateMany({ where: { businessId: business.id, status: "ISSUED", expiresAt: { lt: cutoff } }, data: { status: "EXPIRED" } });
  return res.count;
}
