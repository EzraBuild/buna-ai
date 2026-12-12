import { z } from "zod";
import { db } from "@/lib/db";
import type { Business, Goal } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import type { JobHandler } from "@/lib/jobs/runner";
import { PermanentError } from "@/lib/jobs/queue";
import { runAgent } from "@/lib/ai/run";
import { contextBlock } from "@/lib/agents/context";
import { goalProgress, platformFunnels, campaignEconomics, holdoutLift } from "@/lib/analytics/metrics";
import { notifyOwner } from "@/lib/notify";
import { businessNow, shortDate } from "@/lib/time";
import { birr } from "@/lib/money";

/**
 * The goal review (DESIGN.md step 9): at the deadline the Analyst writes up the result against
 * the measure and what worked; the Manager proposes the next goal for the owner to approve.
 * All numbers come from code; the model writes the "what worked" lines and the next goal.
 */

export const REVIEW_PROMPT_VERSION = "manager.review@v1";

const reviewSchema = z.object({
  whatWorked: z.array(z.string()).describe("Two or three short lines, based only on the numbers given"),
  nextGoal: z.string().describe("One sentence: the next goal you'd suggest, in the owner's words style, e.g. 'turn 40 of them into regulars by the end of February'"),
});

export async function reviewFacts(business: Business, goal: Goal) {
  const progress = await goalProgress(goal);
  const from = goal.agreedAt ?? goal.createdAt;
  const redeemers = await db.redemption.findMany({ where: { campaign: { goalId: goal.id }, customerId: { not: null } }, select: { customerId: true } });
  const ids = [...new Set(redeemers.map((r) => r.customerId!))];
  const customers = await db.customer.findMany({ where: { id: { in: ids } }, select: { firstSeenAt: true, visits: true } });
  const newShare = customers.length ? customers.filter((c) => c.firstSeenAt >= from).length / customers.length : null;
  const returning = customers.filter((c) => c.visits >= 2).length;
  const funnels = await platformFunnels(business, from);
  const ranked = Object.entries(funnels).sort((a, b) => b[1].redemptions - a[1].redemptions);
  const econ = await campaignEconomics(business, goal.id);
  const revenue = econ.reduce((s, c) => s + c.revenueCents, 0);
  const discount = econ.reduce((s, c) => s + c.discountCents, 0);
  const lift = await holdoutLift(business);
  const plans = await db.plan.count({ where: { goalId: goal.id, status: { in: ["ACTIVE", "SUPERSEDED"] } } });
  return { target: goal.target, progress, met: goal.target ? progress >= goal.target : false, newShare, returning, uniqueCustomers: customers.length, platforms: ranked.map(([p, f]) => ({ platform: p, claims: f.claims, redemptions: f.redemptions })), revenueCents: revenue, discountCents: discount, offers: econ.map((c) => ({ offer: c.offerText, redemptions: c.redemptions })), lift, replans: Math.max(0, plans - 1) };
}

export async function writeReview(business: Business, goal: Goal): Promise<Record<string, unknown>> {
  if (goal.review) return { already: true };
  const facts = await reviewFacts(business, goal);
  const learnings = await db.learning.findMany({ where: { businessId: business.id, active: true }, take: 5 });
  const { output } = await runAgent({
    agent: "manager",
    purpose: "goal_review",
    promptVersion: REVIEW_PROMPT_VERSION,
    businessId: business.id,
    goalId: goal.id,
    system: "You are Buna's Manager, writing the review of a finished goal for a café owner in Addis Ababa. Use only the facts given. Be honest and brief.",
    prompt: ["TASK: goal_review", contextBlock({ language: business.language, goal: goal.measureText ?? goal.jobText, why: goal.why, facts, learnings: learnings.map((l) => l.statement) })].join("\n\n"),
    schema: reviewSchema,
    temperature: 0.4,
    cache: true,
  });
  const top = facts.platforms.filter((p) => p.redemptions > 0).slice(0, 2).map((p) => (p.platform === "TIKTOK" ? "TikTok" : p.platform.charAt(0) + p.platform.slice(1).toLowerCase()));
  const lines = [
    `Goal review: ${goal.measureText ?? goal.jobText}`,
    `Result: ${facts.progress} of ${facts.target}${facts.met ? " ✅" : ""}${facts.newShare !== null ? `, and ${Math.round(facts.newShare * 100)}% of them were new` : ""}.`,
    top.length ? `${top.join(" and ")} did most of the work.` : "",
    facts.discountCents ? `Sales from offer visits: about ${birr(facts.revenueCents)}, for ${birr(facts.discountCents)} in discounts.` : "",
    facts.lift ? `Holdout days: ${facts.lift.offerDayAvg.toFixed(0)} customers on offer days vs ${facts.lift.holdoutDayAvg.toFixed(0)} without offers (lift about ${facts.lift.lift.toFixed(0)} a day).` : "Lift isn't measured yet (enter daily customer numbers to get holdout days).",
    "",
    ...output.whatWorked.map((w) => `• ${w}`),
    "",
    `Next, I'd suggest: ${output.nextGoal}`,
    "How did I do?",
  ].filter((l, i, a) => l !== "" || (a[i - 1] !== "" && i > 0));
  await db.goal.update({
    where: { id: goal.id },
    data: { status: "REVIEW", review: { facts, whatWorked: output.whatWorked, text: lines.join("\n"), at: businessNow(business).toISOString() } as unknown as Prisma.InputJsonValue, nextGoalProposal: output.nextGoal },
  });
  // Running offers end with the goal; codes already issued still work until they expire.
  await db.campaign.updateMany({ where: { goalId: goal.id, status: { in: ["ACTIVE", "PAUSED"] } }, data: { status: "ENDED" } });
  await db.plan.updateMany({ where: { goalId: goal.id, status: "ACTIVE" }, data: { status: "SUPERSEDED" } });
  await db.planTask.updateMany({ where: { goalId: goal.id, status: { in: ["PENDING", "QUEUED"] } }, data: { status: "CANCELLED", error: "Goal ended" } });
  await notifyOwner(business.id, lines.join("\n"), {
    keyboard: {
      inline_keyboard: [
        [1, 2, 3, 4, 5].map((n) => ({ text: `${n}⭐`, callback_data: `gr:${goal.id}:${n}` })),
        [{ text: "Start the next goal", callback_data: `goal:${goal.id}:next` }],
      ],
    },
    kind: "goal_review",
  });
  return { facts, deadline: goal.deadline ? shortDate(goal.deadline) : null };
}

export const jobGoalReview: JobHandler = async (payload) => {
  const goal = await db.goal.findUnique({ where: { id: String(payload.goalId) }, include: { business: true } });
  if (!goal) throw new PermanentError("Goal not found");
  if (goal.status !== "ACTIVE") return { skipped: goal.status };
  return writeReview(goal.business, goal);
};
