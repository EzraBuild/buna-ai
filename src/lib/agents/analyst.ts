import { db } from "@/lib/db";
import type { Business, Goal } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import type { JobHandler } from "@/lib/jobs/runner";
import { PermanentError, enqueue } from "@/lib/jobs/queue";
import { computeForecast, platformFunnels, postFunnels, campaignEconomics, goalProgress } from "@/lib/analytics/metrics";
import { ON_TRACK, OFF_TRACK } from "@/lib/analytics/forecast";
import { observe, clearlyWorse } from "@/lib/learning/thompson";
import { notifyOwner } from "@/lib/notify";
import { businessNow, MS_DAY, MS_HOUR, shortDate, addisDayKey, dbDate, addDays, addisParts } from "@/lib/time";
import { birr } from "@/lib/money";
import { offerSpecSchema } from "@/lib/attribution/offers";

/**
 * The Analyst measures results, forecasts the goal and updates what Buna has learned.
 * Daily: progress and forecast, checkpoints (a replan below 70%), stalled campaigns, platform
 * comparisons, Thompson-sampling updates. Weekly: a report. At the deadline: the goal review.
 */

const platformName = (p: string) => (p === "TIKTOK" ? "TikTok" : p.charAt(0) + p.slice(1).toLowerCase());

export async function analystDaily(business: Business, goal: Goal): Promise<Record<string, unknown>> {
  const now = businessNow(business);
  const f = await computeForecast(business, goal);
  if (!f) return { skipped: "goal has no target" };
  await db.goal.update({ where: { id: goal.id }, data: { lastForecast: { ...f, at: now.toISOString() } as unknown as Prisma.InputJsonValue } });
  const out: Record<string, unknown> = { forecast: f };

  // Checkpoints that have passed, from any plan version: a replan never moves a checkpoint out of reach.
  const due = await db.checkpoint.findMany({ where: { goalId: goal.id, evaluatedAt: null, date: { lte: now } }, orderBy: { date: "asc" } });
  let replan = false;
  if (due.length) {
    await db.checkpoint.updateMany({ where: { id: { in: due.map((c) => c.id) } }, data: { actualRedemptions: f.progress, probability: f.probability, evaluatedAt: now } });
    // One evaluation per day, however many versions had a checkpoint due.
    if (f.probability < ON_TRACK) replan = true;
    if (f.probability < OFF_TRACK) {
      const g = await db.goal.update({ where: { id: goal.id }, data: { offTrackStreak: { increment: 1 } } });
      if (g.offTrackStreak >= 2 && !g.offersPaused) {
        await db.goal.update({ where: { id: goal.id }, data: { offersPaused: true } });
        await notifyOwner(
          business.id,
          `An honest note about the goal: after two checkpoints, reaching ${goal.target} by ${goal.deadline ? shortDate(goal.deadline) : "the deadline"} looks unlikely (${Math.round(f.probability * 100)}%). We're at ${f.progress}, heading for about ${f.expectedAtDeadline}.\nI've stopped adding new offers so we don't spend budget on a lost cause. Options:\n• move the deadline\n• lower the target to about ${Math.max(f.progress + 1, f.expectedAtDeadline)}\n• raise the budget\nTell me which, in your own words.`,
          { kind: "goal_out_of_reach" },
        );
        out.offersPaused = true;
      }
    } else {
      await db.goal.update({ where: { id: goal.id }, data: { offTrackStreak: 0 } });
    }
  }
  if (replan && !goal.offersPaused) {
    await enqueue({
      type: "manager.replan",
      key: `replan:checkpoint:${goal.id}:${addisDayKey(now)}`,
      businessId: business.id,
      payload: { goalId: goal.id, trigger: "CHECKPOINT", reason: `At the checkpoint the goal is ${Math.round(f.probability * 100)}% likely (below ${Math.round(ON_TRACK * 100)}%): ${f.progress} of ${goal.target}` },
    });
    out.replan = true;
  }

  // Campaigns that were promoted for 3 days and got no claims (once a week per campaign, so it isn't noise).
  const active = await db.campaign.findMany({ where: { goalId: goal.id, status: "ACTIVE", startsAt: { lte: new Date(now.getTime() - 3 * MS_DAY) } } });
  const since = new Date(now.getTime() - 3 * MS_DAY);
  for (const c of active) {
    const [recent, promoted] = await Promise.all([
      db.code.count({ where: { campaignId: c.id, issuedAt: { gte: since } } }),
      db.post.count({ where: { campaignId: c.id, status: "PUBLISHED", publishedAt: { gte: since } } }),
    ]);
    if (recent === 0 && promoted > 0) {
      const week = Math.floor(now.getTime() / (7 * MS_DAY));
      await db.boardItem.create({
        data: { businessId: business.id, goalId: goal.id, fromAgent: "analyst", kind: "INSIGHT", title: `No claims for 3 days: ${c.offerText ?? c.name}`, body: `${promoted} post${promoted === 1 ? "" : "s"} promoted it and nobody claimed. Try a different time, platform or offer type.`, data: { campaignId: c.id }, dedupeKey: `stalled:${c.id}:${week}` },
      }).catch(() => {});
    }
  }

  // Learn from posts that have had a day to bring people in.
  const posts = await db.post.findMany({ where: { businessId: business.id, status: "PUBLISHED", observedAt: null, publishedAt: { lte: new Date(now.getTime() - 24 * MS_HOUR) } }, include: { campaign: true } });
  if (posts.length) {
    const funnels = await postFunnels(business, posts.map((p) => p.id));
    for (const p of posts) {
      const r = Math.round(funnels.get(p.id)?.redemptions ?? 0);
      await observe(business.id, "PLATFORM", p.platform, 1, r);
      await observe(business.id, "TIME_SLOT", p.timeSlot, 1, r);
      await observe(business.id, "POST_TYPE", p.postType, 1, r);
      const spec = p.campaign ? offerSpecSchema.safeParse(p.campaign.offer) : null;
      if (spec?.success) await observe(business.id, "OFFER_TYPE", spec.data.type, 1, r);
      await db.post.update({ where: { id: p.id }, data: { observedAt: now } });
    }
    out.observed = posts.length;
  }

  // Is one platform clearly worse than another? (Stability: only post when the evidence is strong.)
  const arms = await db.arm.findMany({ where: { businessId: business.id, dimension: "PLATFORM", pulls: { gte: 3 } } });
  for (const a of arms) {
    for (const b of arms) {
      if (a.option === b.option) continue;
      if (clearlyWorse(a, b)) {
        const ratio = b.shape / b.rate / Math.max(0.01, a.shape / a.rate);
        await db.boardItem.create({
          data: {
            businessId: business.id,
            goalId: goal.id,
            fromAgent: "analyst",
            kind: "INSIGHT",
            title: `${platformName(b.option)} posts bring ${ratio.toFixed(1)}× the redemptions of ${platformName(a.option)}`,
            body: `${platformName(b.option)}: ${b.rewards} redemptions from ${b.pulls} posts. ${platformName(a.option)}: ${a.rewards} from ${a.pulls}. Consider moving offer posts.`,
            data: { better: b.option, worse: a.option },
            dedupeKey: `platform:${a.option}<${b.option}:${addisDayKey(now).slice(0, 7)}`,
          },
        }).catch(() => {});
        await db.learning.upsert({
          where: { businessId_key: { businessId: business.id, key: `platform:${b.option}>${a.option}` } },
          create: { businessId: business.id, key: `platform:${b.option}>${a.option}`, statement: `${platformName(b.option)} offer posts redeem better than ${platformName(a.option)}`, evidence: { better: { posts: b.pulls, redemptions: b.rewards }, worse: { posts: a.pulls, redemptions: a.rewards } }, confidence: 0.95 },
          update: { evidence: { better: { posts: b.pulls, redemptions: b.rewards }, worse: { posts: a.pulls, redemptions: a.rewards } } },
        });
      }
    }
  }

  // Best time slot by post type, once there's enough data.
  const slotArms = await db.arm.findMany({ where: { businessId: business.id, dimension: "TIME_SLOT", pulls: { gte: 4 } }, orderBy: { rewards: "desc" } });
  if (slotArms.length >= 2) {
    const best = slotArms.reduce((x, y) => (y.shape / y.rate > x.shape / x.rate ? y : x));
    await db.learning.upsert({
      where: { businessId_key: { businessId: business.id, key: "best_time_slot" } },
      create: { businessId: business.id, key: "best_time_slot", statement: `${best.option.toLowerCase()} posts bring the most redemptions`, evidence: slotArms.map((s) => ({ slot: s.option, posts: s.pulls, redemptions: s.rewards })), confidence: 0.7 },
      update: { statement: `${best.option.toLowerCase()} posts bring the most redemptions`, evidence: slotArms.map((s) => ({ slot: s.option, posts: s.pulls, redemptions: s.rewards })) },
    });
  }

  // Reactions on Facebook and Instagram posts (the second signal).
  const metaPosts = await db.post.findMany({ where: { businessId: business.id, status: "PUBLISHED", platform: { in: ["FACEBOOK", "INSTAGRAM"] }, publishedAt: { gte: new Date(now.getTime() - 7 * MS_DAY) } }, take: 20 });
  if (metaPosts.length) {
    const { fetchPostStats } = await import("@/lib/platforms/meta");
    for (const p of metaPosts) {
      const s = await fetchPostStats(business, p).catch(() => null);
      if (s) await db.post.update({ where: { id: p.id }, data: { reactions: s.reactions, comments: s.comments } });
    }
  }

  // Two weeks of real data replace the owner's estimate.
  if (goal.baselineIsEstimate && goal.agreedAt && now.getTime() - goal.agreedAt.getTime() > 14 * MS_DAY) {
    await db.goal.update({ where: { id: goal.id }, data: { baselineIsEstimate: false } });
  }

  await scheduleHoldoutDays(business);
  return out;
}

/** Owners who enter daily sales get a few random days a month with no offer posts, to measure lift. */
async function scheduleHoldoutDays(business: Business) {
  const now = businessNow(business);
  const entered = await db.dailyStat.count({ where: { businessId: business.id, customers: { not: null }, date: { gte: dbDate(addisDayKey(addDays(now, -30))) } } });
  if (entered < 7) return;
  const upcoming = await db.dailyStat.count({ where: { businessId: business.id, holdoutDay: true, date: { gte: dbDate(addisDayKey(now)), lte: dbDate(addisDayKey(addDays(now, 30))) } } });
  if (upcoming >= 2) return;
  const seed = [...business.id].reduce((s, ch) => s + ch.charCodeAt(0), 0) + addisParts(now).month;
  const day = addDays(now, 7 + (seed % 20));
  await db.dailyStat.upsert({ where: { businessId_date: { businessId: business.id, date: dbDate(addisDayKey(day)) } }, create: { businessId: business.id, date: dbDate(addisDayKey(day)), holdoutDay: true }, update: { holdoutDay: true } });
}

export async function weeklyReport(business: Business, goalId: string): Promise<Record<string, unknown>> {
  const goal = await db.goal.findUnique({ where: { id: goalId } });
  if (!goal) return { skipped: true };
  const now = businessNow(business);
  const since = new Date(now.getTime() - 7 * MS_DAY);
  const f = await computeForecast(business, goal);
  const funnels = await platformFunnels(business, since);
  const econ = (await campaignEconomics(business, goal.id)).filter((c) => c.redemptions > 0);
  const learnings = await db.learning.findMany({ where: { businessId: business.id, active: true }, orderBy: { updatedAt: "desc" }, take: 2 });
  const lines = [
    `Buna · weekly report`,
    `Goal: ${goal.measureText ?? goal.jobText}`,
    f ? `Progress: ${f.progress} of ${goal.target} · ${Math.round(f.probability * 100)}% likely (${f.status.replace("_", " ")}), heading for about ${f.expectedAtDeadline}` : "",
    "",
    "Last 7 days, by platform (claimed → redeemed):",
    ...Object.entries(funnels)
      .filter(([, x]) => x.claims || x.redemptions)
      .map(([p, x]) => `• ${platformName(p)}: ${x.claims} → ${x.redemptions}`),
    econ.length ? `\nOffers: ${econ.map((c) => `${c.offerText}: ${c.redemptions} visits, about ${birr(c.revenueCents)} in sales for ${birr(c.discountCents)} in discounts`).join("; ")}` : "",
    learnings.length ? `\nWhat I've learned: ${learnings.map((l) => l.statement).join("; ")}.` : "",
  ].filter((l) => l !== "");
  await notifyOwner(business.id, lines.join("\n"), { kind: "weekly_report" });
  return { sent: true };
}

export const jobAnalystDaily: JobHandler = async (payload) => {
  const goal = await db.goal.findUnique({ where: { id: String(payload.goalId) }, include: { business: true } });
  if (!goal) throw new PermanentError("Goal not found");
  if (goal.status !== "ACTIVE") return { skipped: goal.status };
  return analystDaily(goal.business, goal);
};

export const jobAnalystWeekly: JobHandler = async (payload) => {
  const business = await db.business.findUniqueOrThrow({ where: { id: String(payload.businessId) } });
  return weeklyReport(business, String(payload.goalId));
};

export async function progressNow(goal: Goal) {
  return goalProgress(goal);
}
