import { db } from "@/lib/db";
import type { Business, Goal } from "@/generated/prisma/client";
import { runAgent } from "@/lib/ai/run";
import { planSchema, type Plan } from "@/lib/runtime/plan-schema";
import { validatePlan, offerHash, type ValidationContext } from "@/lib/runtime/validator";
import { planCapabilityGuide } from "@/lib/runtime/capabilities";
import { calendarContext, contextBlock, menuContext, rulesAndNotes, todayContext, platformsContext } from "@/lib/agents/context";
import { drawPreferences, seedFrom } from "@/lib/learning/thompson";
import { offerWindowSchema, type OfferWindow } from "@/lib/attribution/offers";
import { committedBudgetCents } from "@/lib/runtime/approvals";
import { savePlanVersion, diffPlans, StalePlanError } from "@/lib/runtime/plans";
import { gate } from "@/lib/runtime/policy";
import { notifyOwner } from "@/lib/notify";
import { alertDeveloper } from "@/lib/alerts";
import { businessNow, addDays, addisDayKey, dbDate } from "@/lib/time";

/**
 * The Manager writes its own plan as typed data (DESIGN.md "Plans, progress and replanning").
 * Code validates it; an invalid plan goes back with the errors, and after two failed tries
 * Buna asks the owner. The first plan of every goal waits for the owner's approval.
 */

export const PLAN_PROMPT_VERSION = "manager.plan@v5";
export const PLAN_HORIZON_DAYS = 14;

const SYSTEM = `You are Buna's Manager agent: an AI marketing employee for a café in Addis Ababa. You own a business goal and write the plan your team carries out.
Your team: scout (calendar, weather, competitors), copywriter (posts in English or Amharic, TikTok filming briefs), designer (renders the images automatically after each draft_post), concierge (answers customers), analyst (tracking, reports).
Write a plan as JSON matching the schema. Hard rules (code checks them and rejects the plan otherwise):
- Plan the next ${PLAN_HORIZON_DAYS} days in detail (max 60 tasks), with checkpoints all the way to the deadline. You'll extend the plan later.
- Use only the capabilities listed, each with its own agent. Every task's workstream must be one of the plan's workstreams, and every workstream needs tasks.
- Offers: each offer belongs to a campaign with a window that overlaps the goal's window. The campaign budgets plus the budget already committed must fit the goal's budget. Respect cost floors and never-discount items (CONTEXT_JSON.menu). Offer item ids must be menu ids. Every offer needs a create_offer task, and OFFER posts about it must depend on that task.
- Existing campaigns (CONTEXT_JSON.existingCampaigns) are already approved: reuse their key unchanged to keep them. A new campaign needs a key that isn't in existingCampaigns or endedCampaignKeys.
- Posts: draft_post with platforms from CONTEXT_JSON.usablePlatforms only, a postType and timeSlot, and due = the publish time (YYYY-MM-DDTHH:mm, Addis time). At most 2 posts per platform per day.
- On fasting days (CONTEXT_JSON.calendar), feature only fastingFriendly items. FASTING posts feature only fastingFriendly items.
- No OFFER posts on holdout days.
- Plan around holidays in the calendar (a HOLIDAY post a day or two before), and prefer options that learning ranks higher (CONTEXT_JSON.learning), but pinned items always win.
- Never write prices in briefs: the copywriter and code handle prices.
- A new item (from the owner's notes) gets a teaser, a launch post and a follow-up. Events take RSVPs through the bot (create_event).
- For TikTok videos, add a filming_brief task: the owner films the real café; don't plan AI-generated video.
- During Ramadan (calendar), consider an offer around iftar (after sunset) if the café has Muslim customers.
Be concrete and realistic for a small café: about 3 to 5 offer posts a week across platforms, plus fasting-menu posts on Wednesdays and Fridays if there are fasting-friendly items.`;

export async function buildValidationContext(business: Business, goal: Goal, existingPlanKeys?: Set<string>): Promise<ValidationContext> {
  const now = businessNow(business);
  const [menu, platforms, calendar] = await Promise.all([
    db.menuItem.findMany({ where: { businessId: business.id } }),
    platformsContext(business.id),
    calendarContext(business, 70),
  ]);
  const campaigns = await db.campaign.findMany({ where: { goalId: goal.id, status: { in: ["ACTIVE", "PAUSED"] } } });
  const existingCampaigns: ValidationContext["existingCampaigns"] = {};
  for (const c of campaigns) if (c.planKey) existingCampaigns[c.planKey] = { offerHash: offerHash(c.offer, c.window), budgetCents: c.budgetCents };
  const keptKeys = existingPlanKeys ?? new Set(Object.keys(existingCampaigns));
  let committedElsewhere = 0;
  for (const c of campaigns) if (!c.planKey || !keptKeys.has(c.planKey)) committedElsewhere += c.budgetCents;
  const ended = await db.campaign.findMany({ where: { goalId: goal.id, status: "ENDED" } });
  for (const c of ended) {
    const spent = await db.redemption.aggregate({ where: { campaignId: c.id }, _sum: { costCents: true } });
    committedElsewhere += spent._sum.costCents ?? 0;
  }
  const holdoutDays = (await db.dailyStat.findMany({ where: { businessId: business.id, holdoutDay: true, date: { gte: dbDate(addisDayKey(now)) } } })).map((d) => d.date.toISOString().slice(0, 10));
  return {
    now,
    goal: {
      deadline: goal.deadline ?? addDays(now, 42),
      budgetCents: goal.budgetCents ?? 0,
      window: (offerWindowSchema.safeParse(goal.window).data ?? { days: [0, 1, 2, 3, 4, 5, 6], startHour: 7, endHour: 21 }) as OfferWindow,
      neverDiscountItemIds: ((goal.constraints ?? {}) as { neverDiscountItemIds?: string[] }).neverDiscountItemIds ?? [],
      offersPaused: goal.offersPaused,
    },
    menu: menu.map((m) => ({ id: m.id, name: m.name, nameAm: m.nameAm, priceCents: m.priceCents, costFloorCents: m.costFloorCents, available: m.available, neverDiscount: m.neverDiscount, fastingFriendly: m.fastingFriendly })),
    usablePlatforms: platforms.filter((p) => p.publishes !== "none").map((p) => p.platform),
    calendar: calendar.map((c) => ({ date: c.date, fasting: c.fasting, holidays: c.holidays })),
    committedElsewhereCents: committedElsewhere,
    existingCampaigns,
    endedCampaignKeys: ended.map((c) => c.planKey).filter((k): k is string => Boolean(k)),
    holdoutDays,
  };
}

export async function planningPrompt(business: Business, goal: Goal, trigger: string, extra: { reason?: string; previous?: Plan | null; errors?: string[] }) {
  const [menu, rules, platforms, calendar, prefs] = await Promise.all([
    menuContext(business.id),
    rulesAndNotes(business.id),
    platformsContext(business.id),
    calendarContext(business, PLAN_HORIZON_DAYS + 3),
    // Seeded by the café, its day and the trigger: exploration still varies day to day, and a
    // simulated month (or an eval) can be replayed exactly.
    drawPreferences(business.id, seedFrom(`${business.name}|${addisDayKey(businessNow(business))}|${trigger}|${extra.errors?.length ?? 0}`)),
  ]);
  const vctx = await buildValidationContext(business, goal);
  const campaigns = await db.campaign.findMany({ where: { goalId: goal.id, status: { in: ["ACTIVE", "PAUSED"] } } });
  const board = await db.boardItem.findMany({ where: { businessId: business.id, status: "OPEN" }, orderBy: { createdAt: "desc" }, take: 10 });
  const learnings = await db.learning.findMany({ where: { businessId: business.id, active: true }, take: 10 });
  const ctx = {
    language: business.language,
    cafe: business.name,
    today: todayContext(business),
    goal: {
      job: goal.jobText,
      why: goal.why,
      limits: goal.limits,
      measure: goal.measureText,
      target: goal.target,
      window: vctx.goal.window,
      deadline: addisDayKey(vctx.goal.deadline),
      budgetBirr: vctx.goal.budgetCents / 100,
      committedBirr: (await committedBudgetCents(goal.id)) / 100,
      neverDiscountItemIds: vctx.goal.neverDiscountItemIds,
      forecast: goal.lastForecast,
      offersPaused: goal.offersPaused,
    },
    menu,
    rules: rules.rules,
    notes: rules.notes,
    usablePlatforms: vctx.usablePlatforms,
    platforms,
    calendar: calendar.filter((c) => c.fasting || c.holidays.length || c.ramadan),
    holdoutDays: vctx.holdoutDays,
    learning: {
      platformOrder: prefs.PLATFORM.filter((p) => vctx.usablePlatforms.includes(p.option)).map((p) => p.option),
      timeSlotOrder: prefs.TIME_SLOT.map((p) => p.option),
      postTypeOrder: prefs.POST_TYPE.map((p) => p.option),
      offerTypeOrder: prefs.OFFER_TYPE.map((p) => p.option),
      learnings: learnings.map((l) => l.statement),
    },
    endedCampaignKeys: vctx.endedCampaignKeys ?? [],
    existingCampaigns: campaigns.map((c) => ({ key: c.planKey, name: c.name, offer: c.offer, window: c.window, offerText: c.offerText, budgetBirr: c.budgetCents / 100, status: c.status, startDate: addisDayKey(c.startsAt), endDate: addisDayKey(c.endsAt) })),
    board: board.map((b) => ({ from: b.fromAgent, kind: b.kind, title: b.title, body: b.body, fromCustomer: b.fromCustomer })),
    previousPlan: extra.previous ? { hypothesis: extra.previous.hypothesis, workstreams: extra.previous.workstreams, campaigns: extra.previous.campaigns.map((c) => c.key) } : null,
  };
  const prompt = [
    `TASK: write_plan`,
    `TRIGGER: ${trigger}${extra.reason ? ` (${extra.reason})` : ""}`,
    `CAPABILITIES:\n${planCapabilityGuide()}`,
    contextBlock(ctx),
    extra.errors?.length ? `YOUR PREVIOUS PLAN WAS REJECTED BY THE VALIDATOR. Fix every error:\n${extra.errors.map((e) => `- ${e}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return { prompt, vctx };
}

export type PlanOutcome = { status: "pending_approval" | "active" | "invalid" | "superseded"; planId: string; errors?: string[]; warnings?: string[] };

export async function writePlan(business: Business, goal: Goal, trigger: string, opts: { reason?: string } = {}): Promise<PlanOutcome> {
  try {
    return await writePlanInner(business, goal, trigger, opts);
  } catch (e) {
    // Another replan for this café saved a version first: this one is dropped (it was based on old facts).
    if (e instanceof StalePlanError) return { status: "superseded", planId: "", errors: [e.message] };
    throw e;
  }
}

async function writePlanInner(business: Business, goal: Goal, trigger: string, opts: { reason?: string }): Promise<PlanOutcome> {
  const latestVersion = (await db.plan.findFirst({ where: { goalId: goal.id }, orderBy: { version: "desc" }, select: { version: true } }))?.version ?? 0;
  const previousRow = await db.plan.findFirst({ where: { goalId: goal.id, status: "ACTIVE" }, orderBy: { version: "desc" } });
  // Stored JSON is checked like any other input: a row that isn't a valid plan counts as no plan.
  const previous: Plan | null = planSchema.safeParse(previousRow?.data).data ?? null;
  let errors: string[] = [];
  let last: { plan: unknown; runId: string } | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const { prompt, vctx } = await planningPrompt(business, goal, trigger, { reason: opts.reason, previous, errors });
    const { output, runId } = await runAgent({
      agent: "manager",
      purpose: trigger === "FIRST" ? "first_plan" : "replan",
      promptVersion: PLAN_PROMPT_VERSION,
      businessId: business.id,
      goalId: goal.id,
      planVersion: (previousRow?.version ?? 0) + 1,
      system: SYSTEM,
      prompt,
      schema: planSchema,
      temperature: 0.4,
      inputs: { trigger, reason: opts.reason ?? null, attempt },
    });
    last = { plan: output, runId };
    const result = validatePlan(output, vctx);
    await db.agentStep.create({
      data: { runId, idx: 100 + attempt, kind: "validation", name: result.ok ? "valid" : "invalid", data: { errors: result.errors, warnings: result.warnings } },
    });
    if (result.ok && result.plan) {
      const row = await savePlanVersion({
        goal,
        plan: result.plan,
        status: "PENDING_APPROVAL",
        trigger,
        reason: opts.reason ?? (trigger === "FIRST" ? "First plan for the goal" : trigger),
        diff: diffPlans(previous, result.plan),
        attempt,
        agentRunId: runId,
        expectedLatestVersion: latestVersion,
      });
      const res = await gate({
        business,
        capability: trigger === "FIRST" || !previousRow ? "activate_first_plan" : "activate_plan",
        actor: "manager",
        input: { planId: row.id },
        idempotencyKey: `activate-plan:${row.id}`,
        goalId: goal.id,
        origin: "plan",
      });
      if (res.decision === "REFUSED") throw new Error(`Plan activation refused: ${res.reason}`);
      if (res.decision === "EXECUTED" && previousRow) await reportReplan(business, goal, row.id);
      return { status: res.decision === "EXECUTED" ? "active" : "pending_approval", planId: row.id, warnings: result.warnings };
    }
    errors = result.errors;
  }

  // Two failed tries: keep the attempt for the record and ask the owner.
  const row = await savePlanVersion({
    goal,
    plan: (planSchema.safeParse(last?.plan).data ?? { hypothesis: "(invalid)", workstreams: [], campaigns: [], tasks: [], checkpoints: [] }) as Plan,
    status: "INVALID",
    trigger,
    reason: "Failed validation twice",
    validationErrors: errors,
    attempt: 2,
    agentRunId: last?.runId ?? null,
    expectedLatestVersion: latestVersion,
  });
  await notifyOwner(
    business.id,
    `I couldn't make a plan that passes my own checks for "${goal.measureText ?? goal.jobText}":\n${errors.slice(0, 4).map((e) => `• ${e}`).join("\n")}\n\nCould you help? For example, raise the budget, allow another item to be discounted, or connect another platform. Then tell me in your own words.`,
    { kind: "plan_invalid" },
  );
  await alertDeveloper({ kind: "plan_invalid", message: `Plan for goal ${goal.id} failed validation twice: ${errors.slice(0, 3).join("; ")}`, businessId: business.id, dedupeKey: `plan-invalid:${row.id}` });
  return { status: "invalid", planId: row.id, errors };
}

/** A replan that ran without asking (level 2+): tell the owner what changed and why. */
async function reportReplan(business: Business, goal: Goal, planId: string) {
  const plan = await db.plan.findUniqueOrThrow({ where: { id: planId } });
  const diff = (plan.diff ?? []) as string[];
  await notifyOwner(business.id, `I changed the plan (v${plan.version}): ${plan.reason}\n${diff.slice(0, 5).map((d) => `• ${d}`).join("\n")}`, { kind: "replan" });
  void goal;
}
