import { db } from "@/lib/db";
import type { JobHandler } from "@/lib/jobs/runner";
import { sendMessage, TelegramError } from "@/lib/telegram/api";
import { t } from "@/lib/telegram/messages";
import { notifyOwner } from "@/lib/notify";
import { PermanentError } from "@/lib/jobs/queue";
import { setFlow } from "@/lib/telegram/context";

/**
 * After a redeemed visit the bot asks for a one-tap rating. Google doesn't allow asking only
 * happy customers for reviews, so EVERY customer who rates gets the review link. Low ratings
 * also go straight to the owner.
 */

export const LOW_RATING = 3;

export const jobAskRating: JobHandler = async (payload) => {
  const redemption = await db.redemption.findUnique({ where: { id: String(payload.redemptionId) }, include: { business: true, feedback: true } });
  if (!redemption || !redemption.customerId || redemption.feedback) return { skipped: true };
  const customer = await db.customer.findUnique({ where: { id: redemption.customerId } });
  if (!customer || customer.botBlocked) return { skipped: true };
  try {
    await sendMessage(customer.telegramUserId, t(customer.language, "ratingAsk", { cafe: redemption.business.name }), {
      keyboard: { inline_keyboard: [[1, 2, 3, 4, 5].map((n) => ({ text: `${n} ⭐`, callback_data: `rate:${redemption.id}:${n}` }))] },
    });
  } catch (e) {
    if (e instanceof TelegramError && e.isBlocked) {
      await db.customer.update({ where: { id: customer.id }, data: { botBlocked: true } });
      return { skipped: "blocked" };
    }
    throw e;
  }
  return { asked: true };
};

export const jobRated: JobHandler = async (payload) => {
  const rating = Number(payload.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new PermanentError("Rating must be 1-5");
  const redemption = await db.redemption.findUnique({ where: { id: String(payload.redemptionId) }, include: { business: true } });
  if (!redemption || redemption.customerId !== String(payload.customerId)) throw new PermanentError("Rating doesn't match a redemption of this customer");
  const customer = await db.customer.findUniqueOrThrow({ where: { id: redemption.customerId } });
  const business = redemption.business;

  const fb = await db.feedback.upsert({
    where: { redemptionId: redemption.id },
    create: { businessId: business.id, customerId: customer.id, redemptionId: redemption.id, rating },
    update: {},
  });

  if (!fb.reviewLinkSent) {
    const text = business.reviewLink
      ? t(customer.language, "ratingThanks", { cafe: business.name, link: business.reviewLink })
      : t(customer.language, "ratingThanksNoLink");
    await sendMessage(customer.telegramUserId, text, { disablePreview: true });
    await db.feedback.update({ where: { id: fb.id }, data: { reviewLinkSent: true } });
  }

  if (fb.rating <= LOW_RATING && !fb.ownerNotified) {
    await sendMessage(customer.telegramUserId, t(customer.language, "ratingLowFollowUp"));
    await setFlow(customer.telegramUserId, { kind: "rating_comment", feedbackId: fb.id });
    await notifyOwner(business.id, `${customer.firstName ?? "A customer"} rated their visit ${fb.rating} of 5. I've asked what went wrong and will pass on anything they say.`, {
      kind: "low_rating",
    });
    await db.feedback.update({ where: { id: fb.id }, data: { ownerNotified: true } });
  }
  return { feedbackId: fb.id };
};

export const jobRewardUnlocked: JobHandler = async (payload) => {
  const customer = await db.customer.findUnique({ where: { id: String(payload.customerId) }, include: { business: true, loyaltyCard: true } });
  if (!customer || !customer.loyaltyCard) return { skipped: true };
  await sendMessage(
    customer.telegramUserId,
    t(customer.language, "rewardUnlocked", { cafe: customer.business.name, reward: customer.business.loyaltyReward, number: customer.loyaltyCard.number }),
  );
  return { sent: true };
};
