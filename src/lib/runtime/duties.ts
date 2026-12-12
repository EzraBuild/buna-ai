import { db } from "@/lib/db";
import type { Business } from "@/generated/prisma/client";
import { enqueue } from "@/lib/jobs/queue";
import { HANDLERS } from "@/lib/jobs/handlers";
import { addisDayKey, addisParts, businessNow, MS_HOUR, MS_DAY } from "@/lib/time";
import { approvalDuties } from "@/lib/runtime/approvals";
import { advancePlans } from "@/lib/runtime/executor";
import { PLAN_HORIZON_DAYS } from "@/lib/agents/manager/planner";

/**
 * Per-business work the tick queues. Every duty has an idempotency key with the business and
 * the day (or the object), so repeated or late ticks never do anything twice.
 */
async function queue(type: string, key: string, businessId: string, payload: Record<string, unknown>): Promise<number> {
  if (!HANDLERS[type]) return 0; // not built in this deployment
  const r = await enqueue({ type, key, businessId, payload });
  return r.created ? 1 : 0;
}

export async function scheduleDuties(business: Business): Promise<number> {
  const now = businessNow(business);
  const p = addisParts(now);
  const day = addisDayKey(now);
  let n = 0;

  // Offers whose dates have passed end (codes already issued still work until they expire).
  await db.campaign.updateMany({ where: { businessId: business.id, status: { in: ["ACTIVE", "PAUSED"] }, endsAt: { lt: now } }, data: { status: "ENDED" } });
  // Once their last code can't be redeemed, ended offers give their unspent budget back (once).
  const { releaseCampaign } = await import("@/lib/runtime/budget");
  for (const c of await db.campaign.findMany({ where: { businessId: business.id, status: "ENDED", releasedAt: null }, select: { id: true } })) {
    await releaseCampaign(c.id, now);
  }
  n += await approvalDuties(business);
  n += await advancePlans(business);

  // Posts due now: publish (the gate re-checks everything).
  const due = await db.post.findMany({
    where: { businessId: business.id, status: { in: ["APPROVED", "PENDING_APPROVAL"] }, scheduledAt: { lte: now } },
    select: { id: true },
  });
  for (const post of due) n += await queue("post.publish", `publish:${post.id}`, business.id, { postId: post.id });

  const goal = await db.goal.findFirst({ where: { businessId: business.id, status: "ACTIVE" }, orderBy: { createdAt: "desc" } });

  // Daily rhythm (Addis time).
  if (p.hour >= 6) n += await queue("scout.daily", `scout:${business.id}:${day}`, business.id, { businessId: business.id });
  if (p.hour >= 10) n += await queue("retention.daily", `retention:${business.id}:${day}`, business.id, { businessId: business.id });
  if (p.hour >= 19 && goal) n += await queue("analyst.daily", `analyst:${business.id}:${day}`, business.id, { businessId: business.id, goalId: goal.id, day });
  if (p.hour >= 19 && (goal || (await db.post.count({ where: { businessId: business.id } })) > 0)) {
    n += await queue("brief.send", `brief:${business.id}:${day}`, business.id, { businessId: business.id, day });
  }
  if (p.weekday === 1 && p.hour >= 9 && goal) n += await queue("analyst.weekly", `weekly:${business.id}:${day}`, business.id, { businessId: business.id, goalId: goal.id });
  if (p.weekday === 1 && p.hour >= 7) n += await queue("scout.competitors", `competitors:${business.id}:${day}`, business.id, { businessId: business.id });

  if (goal) {
    // The deadline passed: the goal review.
    if (goal.deadline && now > goal.deadline) n += await queue("goal.review", `review:${goal.id}`, business.id, { goalId: goal.id });
    // Extend the rolling plan before it runs out.
    const plan = await db.plan.findFirst({ where: { goalId: goal.id, status: "ACTIVE" }, orderBy: { version: "desc" } });
    if (plan && goal.deadline && goal.deadline.getTime() - now.getTime() > 4 * MS_DAY) {
      const lastDue = await db.planTask.aggregate({ where: { planId: plan.id }, _max: { due: true } });
      if (!lastDue._max.due || lastDue._max.due.getTime() - now.getTime() < 4 * MS_DAY) {
        n += await queue("manager.replan", `replan:horizon:${goal.id}:${day}`, business.id, {
          goalId: goal.id,
          trigger: "HORIZON",
          reason: `Extend the plan for the next ${PLAN_HORIZON_DAYS} days`,
        });
      }
    }
    // A task that failed for good, or an insight on the board, wakes the Manager.
    const open = await db.boardItem.findMany({ where: { businessId: business.id, status: "OPEN", toAgent: "manager", createdAt: { lt: new Date(now.getTime() + MS_HOUR) } } });
    const failed = open.filter((b) => b.kind === "TASK_FAILED" || (b.data as { trigger?: string } | null)?.trigger === "PLATFORM_LOST");
    if (failed.length) {
      n += await queue("manager.replan", `replan:failed:${failed.map((f) => f.id).sort().join(",").slice(0, 150)}`, business.id, {
        goalId: goal.id,
        trigger: failed.some((f) => (f.data as { trigger?: string } | null)?.trigger === "PLATFORM_LOST") ? "PLATFORM_LOST" : "TASK_FAILED",
        reason: failed.map((f) => f.title).join("; "),
        boardItemIds: failed.map((f) => f.id),
      });
    }
    const insights = open.filter((b) => b.kind === "INSIGHT" && !failed.includes(b));
    if (insights.length && p.hour >= 7) {
      n += await queue("manager.replan", `replan:insight:${goal.id}:${day}`, business.id, {
        goalId: goal.id,
        trigger: "INSIGHT",
        reason: insights.map((i) => `${i.fromAgent}: ${i.title}`).join("; ").slice(0, 400),
        boardItemIds: insights.map((i) => i.id),
      });
    }
  }
  return n;
}
