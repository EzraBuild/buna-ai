import { db } from "@/lib/db";
import type { Business } from "@/generated/prisma/client";
import type { JobHandler } from "@/lib/jobs/runner";
import { gate } from "@/lib/runtime/policy";
import { computeForecast } from "@/lib/analytics/metrics";
import { addDays, addisDayKey, addisStartOfDay, addisParts, businessNow, clockLabel, shortDate, weekdayName, hourRangeLabel, MS_DAY } from "@/lib/time";
import { offerWindowSchema } from "@/lib/attribution/offers";

/**
 * The evening brief (DESIGN.md "What the owner sees"). Every number and every line is built
 * in code from the database, so the brief always matches what actually happened:
 *   Buna · Tuesday brief / Goal / So far / Today / Tomorrow / Changed / Needs you
 */

const postTypeLabel: Record<string, string> = {
  OFFER: "offer post",
  FASTING: "fasting-menu post",
  NEW_ITEM: "new-item post",
  BEHIND_THE_SCENES: "behind-the-scenes post",
  EVENT: "event post",
  HOLIDAY: "holiday post",
};
const statusLabel = { on_track: "on track", at_risk: "at risk", off_track: "off track" } as const;

export type Brief = { text: string; facts: Record<string, unknown> };

export async function buildBrief(business: Business, at?: Date): Promise<Brief> {
  const now = at ?? businessNow(business);
  const dayStart = addisStartOfDay(now);
  const dayEnd = new Date(dayStart.getTime() + MS_DAY);
  const tomorrowEnd = new Date(dayEnd.getTime() + MS_DAY);
  const goal = await db.goal.findFirst({ where: { businessId: business.id, status: { in: ["ACTIVE", "PLANNING", "REVIEW"] } }, orderBy: { createdAt: "desc" } });

  const [postsOut, claimed, redeemed, tomorrowPosts, pendingApprovals, pendingPosts, plansToday, notableToday, kitsToday] = await Promise.all([
    db.post.count({ where: { businessId: business.id, status: "PUBLISHED", publishedAt: { gte: dayStart, lt: dayEnd } } }),
    db.code.count({ where: { businessId: business.id, issuedAt: { gte: dayStart, lt: dayEnd } } }),
    db.redemption.count({ where: { businessId: business.id, createdAt: { gte: dayStart, lt: dayEnd } } }),
    db.post.findMany({ where: { businessId: business.id, status: { in: ["APPROVED", "PENDING_APPROVAL"] }, scheduledAt: { gte: dayEnd, lt: tomorrowEnd } }, orderBy: { scheduledAt: "asc" } }),
    db.approval.count({ where: { businessId: business.id, status: "PENDING" } }),
    db.post.findMany({ where: { businessId: business.id, status: "PENDING_APPROVAL" }, select: { groupId: true } }),
    goal ? db.plan.findMany({ where: { goalId: goal.id, version: { gt: 1 }, createdAt: { gte: dayStart, lt: dayEnd }, status: { in: ["ACTIVE", "SUPERSEDED", "PENDING_APPROVAL"] } }, orderBy: { createdAt: "asc" } }) : Promise.resolve([]),
    db.actionLog.findMany({ where: { businessId: business.id, tier: "NOTABLE", decision: "EXECUTED", createdAt: { gte: dayStart, lt: dayEnd } } }),
    db.postKit.count({ where: { businessId: business.id, createdAt: { gte: dayStart, lt: dayEnd } } }),
  ]);

  const lines: string[] = [`Buna · ${weekdayName(now)} brief`];
  let f = null;
  if (goal) {
    lines.push(`Goal: ${goal.measureText ?? goal.jobText}`);
    if (goal.status === "ACTIVE") {
      f = await computeForecast(business, goal);
      if (f) lines.push(`So far: ${f.progress} of ${goal.target} · ${Math.round(f.probability * 100)}% likely (${statusLabel[f.status]})`);
    } else if (goal.status === "PLANNING") lines.push("Status: the plan is waiting for your OK.");
  }
  lines.push("");
  lines.push(`Today: ${postsOut} post${postsOut === 1 ? "" : "s"} out, ${claimed} code${claimed === 1 ? "" : "s"} claimed, ${redeemed} redeemed.${kitsToday ? ` ${kitsToday} post${kitsToday === 1 ? "" : "s"} came to you as a kit.` : ""}`);

  // Tomorrow: posts (grouped across platforms) and offers that run tomorrow.
  const groups = new Map<string, (typeof tomorrowPosts)[number]>();
  for (const p of tomorrowPosts) if (!groups.has(p.groupId)) groups.set(p.groupId, p);
  const tomorrowBits = [...groups.values()].map((p) => `${postTypeLabel[p.postType] ?? "post"} at ${clockLabel(addisParts(p.scheduledAt).hour, addisParts(p.scheduledAt).minute)}`);
  const tomorrow = addDays(now, 1);
  const activeOffers = await db.campaign.findMany({ where: { businessId: business.id, status: "ACTIVE", startsAt: { lt: tomorrowEnd }, endsAt: { gte: dayEnd } } });
  for (const c of activeOffers) {
    const w = offerWindowSchema.safeParse(c.window);
    if (w.success && w.data.days.includes(addisParts(tomorrow).weekday)) tomorrowBits.push(`${c.offerText} ${hourRangeLabel(w.data.startHour, w.data.endHour)}`);
  }
  lines.push(`Tomorrow: ${tomorrowBits.length ? tomorrowBits.join(", ") : "nothing scheduled"}.`);

  // Changed: plan versions and notable actions today, each with its reason.
  const changes: string[] = [];
  for (const p of plansToday) {
    const diff = ((p.diff ?? []) as string[]).filter((d) => d !== "No changes to tasks");
    changes.push(`${diff.slice(0, 2).join("; ") || "plan updated"}${p.reason ? `, because ${p.reason.replace(/^\w/, (c) => c.toLowerCase())}` : ""}${p.status === "PENDING_APPROVAL" ? " (waiting for your OK)" : ""}`);
  }
  for (const a of notableToday) if (a.capability !== "activate_plan") changes.push(`${a.capability.replace(/_/g, " ")}: ${a.reason}`);
  if (changes.length) lines.push(`Changed: ${changes.join(". ")}.`);

  lines.push("");
  const reviewGroups = new Set(pendingPosts.map((p) => p.groupId)).size;
  const needs = [pendingApprovals ? `${pendingApprovals} decision${pendingApprovals === 1 ? "" : "s"} (/approvals)` : null, reviewGroups ? `${reviewGroups} post${reviewGroups === 1 ? "" : "s"} to review` : null].filter(Boolean);
  lines.push(`Needs you: ${needs.length ? needs.join(", ") : "nothing today"}.`);

  return {
    text: lines.join("\n"),
    facts: { day: addisDayKey(now), postsOut, claimed, redeemed, forecast: f, tomorrow: tomorrowBits, changes, pendingApprovals, reviewGroups, goal: goal ? { id: goal.id, deadline: goal.deadline ? shortDate(goal.deadline) : null } : null },
  };
}

export const jobBriefSend: JobHandler = async (payload) => {
  const business = await db.business.findUniqueOrThrow({ where: { id: String(payload.businessId) } });
  const brief = await buildBrief(business);
  const res = await gate({ business, capability: "send_brief", actor: "runtime", input: { text: brief.text }, idempotencyKey: `brief:${business.id}:${String(payload.day ?? addisDayKey(businessNow(business)))}` });
  return { decision: res.decision, facts: brief.facts };
};
