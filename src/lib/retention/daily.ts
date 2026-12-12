import { db } from "@/lib/db";
import type { Business } from "@/generated/prisma/client";
import type { JobHandler } from "@/lib/jobs/runner";
import { gate } from "@/lib/runtime/policy";
import { addisDayKey, addisParts, businessNow, MS_DAY } from "@/lib/time";

/**
 * Retention, once a day (10 am):
 * - Win-back: opted-in customers who haven't visited in 30 days get one come-back offer
 *   (at most one a month; the holdout group never does). Off until the owner turns it on.
 * - Birthday month: customers who shared their birth month get one offer that month.
 * Each send goes through the policy gate, which re-checks consent and the rules per customer.
 */

async function pickCampaign(businessId: string, prefer: RegExp) {
  const goal = await db.goal.findFirst({ where: { businessId, status: "ACTIVE" } });
  if (!goal) return null;
  const campaigns = await db.campaign.findMany({ where: { goalId: goal.id, status: "ACTIVE", endsAt: { gt: new Date() } }, orderBy: { unitCostCents: "asc" } });
  return campaigns.find((c) => prefer.test(`${c.name} ${c.workstream ?? ""}`)) ?? campaigns[0] ?? null;
}

export async function retentionDaily(business: Business): Promise<Record<string, number>> {
  const now = businessNow(business);
  const day = addisDayKey(now);
  const out = { winback: 0, birthday: 0, refused: 0 };
  if (business.paused) return out;

  if (business.winbackEnabled) {
    const campaign = await pickCampaign(business.id, /win|back|regular|loyal/i);
    if (campaign) {
      const lapsed = await db.customer.findMany({
        where: {
          businessId: business.id,
          marketingConsent: true,
          botBlocked: false,
          holdout: false,
          lastVisitAt: { lt: new Date(now.getTime() - 30 * MS_DAY) },
          OR: [{ lastWinbackAt: null }, { lastWinbackAt: { lt: new Date(now.getTime() - 30 * MS_DAY) } }],
        },
        take: 50,
      });
      for (const c of lapsed) {
        const r = await gate({ business, capability: "send_winback_message", actor: "runtime", input: { customerId: c.id, campaignId: campaign.id }, idempotencyKey: `winback:${c.id}:${day.slice(0, 7)}` });
        if (r.decision === "EXECUTED") out.winback++;
        else out.refused++;
      }
    }
  }

  if (business.birthdayEnabled) {
    const month = addisParts(now).month;
    const campaign = await pickCampaign(business.id, /birthday/i);
    if (campaign) {
      const due = await db.customer.findMany({
        where: { businessId: business.id, marketingConsent: true, botBlocked: false, birthMonth: month, OR: [{ lastBirthdayYear: null }, { lastBirthdayYear: { not: addisParts(now).year } }] },
        take: 50,
      });
      for (const c of due) {
        const r = await gate({ business, capability: "send_birthday_offer", actor: "runtime", input: { customerId: c.id, campaignId: campaign.id }, idempotencyKey: `birthday:${c.id}:${addisParts(now).year}` });
        if (r.decision === "EXECUTED") out.birthday++;
        else out.refused++;
      }
    }
  }
  return out;
}

export const jobRetentionDaily: JobHandler = async (payload) => {
  const business = await db.business.findUniqueOrThrow({ where: { id: String(payload.businessId) } });
  return retentionDaily(business);
};
