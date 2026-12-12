import { randomInt } from "node:crypto";
import { db, type Tx } from "@/lib/db";
import type { Business, Customer, LoyaltyCard, Member } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { businessNow } from "@/lib/time";
import { t } from "@/lib/telegram/messages";
import { enqueue } from "@/lib/jobs/queue";

/**
 * Loyalty card in the bot. Staff add a stamp with the same tap they use to redeem a code
 * (or by sending the card number), and the reward unlocks by itself.
 * Each stamp has an idempotency key, so a retried message never adds two stamps.
 */

export async function getOrCreateCard(business: Business, customer: Customer): Promise<LoyaltyCard> {
  const existing = await db.loyaltyCard.findUnique({ where: { customerId: customer.id } });
  if (existing) return existing;
  for (let i = 0; i < 10; i++) {
    try {
      return await db.loyaltyCard.create({
        data: { businessId: business.id, customerId: customer.id, number: `L-${randomInt(1000, 10000)}` },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        const again = await db.loyaltyCard.findUnique({ where: { customerId: customer.id } });
        if (again) return again;
        continue; // number collision, try another
      }
      throw e;
    }
  }
  throw new Error("Could not allocate a loyalty card number.");
}

async function ensureCardTx(tx: Tx, business: Business, customerId: string): Promise<LoyaltyCard> {
  const existing = await tx.loyaltyCard.findUnique({ where: { customerId } });
  if (existing) return existing;
  const taken = new Set((await tx.loyaltyCard.findMany({ where: { businessId: business.id }, select: { number: true } })).map((c) => c.number));
  let number = "";
  for (let i = 0; i < 50; i++) {
    number = `L-${randomInt(1000, 10000)}`;
    if (!taken.has(number)) break;
  }
  return tx.loyaltyCard.create({ data: { businessId: business.id, customerId, number } });
}

export type StampResult = { stamps: number; rewardUnlocked: boolean; card: LoyaltyCard; replay: boolean };

export async function addStampTx(
  tx: Tx,
  business: Business,
  customerId: string,
  memberId: string,
  idempotencyKey: string,
  redemptionId: string | null,
): Promise<StampResult> {
  const ensured = await ensureCardTx(tx, business, customerId);
  // Lock the card so two stamps at the same moment can't both read the same count.
  await tx.$queryRaw`SELECT id FROM loyalty_cards WHERE id = ${ensured.id} FOR UPDATE`;
  const card = await tx.loyaltyCard.findUniqueOrThrow({ where: { id: ensured.id } });
  const prior = await tx.stamp.findUnique({ where: { idempotencyKey } });
  if (prior) return { stamps: card.stamps, rewardUnlocked: false, card, replay: true };
  // Unique on idempotencyKey and on redemptionId: one stamp per redemption, whatever retries.
  await tx.stamp.create({ data: { businessId: business.id, cardId: card.id, redemptionId, memberId, idempotencyKey } });
  const next = card.stamps + 1;
  const unlocked = next >= business.loyaltyStampsGoal;
  const updated = await tx.loyaltyCard.update({
    where: { id: card.id },
    data: unlocked ? { stamps: 0, rewardsEarned: { increment: 1 } } : { stamps: next },
  });
  return { stamps: unlocked ? business.loyaltyStampsGoal : next, rewardUnlocked: unlocked, card: updated, replay: false };
}

/** Staff sent a card number: add a stamp for a visit without an offer code. */
export async function stampByCard(business: Business, member: Member, number: string, idempotencyKey: string): Promise<string> {
  if (!member.active || member.businessId !== business.id) return t(business.language, "redeemNotStaff");
  const card = await db.loyaltyCard.findUnique({ where: { businessId_number: { businessId: business.id, number } } });
  if (!card) return t(business.language, "redeemUnknown", { code: number });
  const now = businessNow(business);
  const res = await db.$transaction(async (tx) => {
    const r = await addStampTx(tx, business, card.customerId, member.id, `card:${idempotencyKey}`, null);
    if (!r.replay) await tx.customer.update({ where: { id: card.customerId }, data: { visits: { increment: 1 }, lastVisitAt: now } });
    return r;
  });
  if (res.rewardUnlocked && !res.replay) {
    await enqueue({ type: "customer.rewardUnlocked", key: `reward:card:${idempotencyKey}`, businessId: business.id, payload: { businessId: business.id, customerId: card.customerId } });
    return t(business.language, "stampReward", { number, reward: business.loyaltyReward });
  }
  return t(business.language, "stampOk", { number, stamps: res.stamps, goal: business.loyaltyStampsGoal });
}
