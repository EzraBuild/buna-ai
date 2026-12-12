import { planSchema, type Plan } from "@/lib/runtime/plan-schema";
import { capability } from "@/lib/runtime/capabilities";
import { stableStringify } from "@/lib/crypto";
import { evaluateOffer, validateWindow, type MenuLike, type OfferWindow } from "@/lib/attribution/offers";
import { addisDate, addisDayKey, addisParts, dayKeyToDate, TIME_SLOT_HOURS, slotForHour } from "@/lib/time";

/**
 * Checks a plan before it runs (DESIGN.md "Checked before it runs"):
 * each capability must exist and belong to the right agent, every task must serve the goal,
 * every offer must fit the budget and the cost floors, fasting days must not promote meat or
 * dairy, and dependencies must form a DAG. Errors go back to the Manager; warnings are advice.
 */

export type ValidationContext = {
  now: Date;
  goal: {
    deadline: Date;
    budgetCents: number;
    window: OfferWindow;
    neverDiscountItemIds: string[];
    offersPaused: boolean;
  };
  menu: (MenuLike & { fastingFriendly: boolean })[];
  usablePlatforms: string[];
  calendar: { date: string; fasting: boolean; holidays: string[] }[];
  /** Budget already committed to running campaigns that this plan doesn't include. */
  committedElsewhereCents: number;
  /** Campaigns already approved and running, by plan key: unchanged ones don't need a new approval. */
  existingCampaigns: Record<string, { offerHash: string; budgetCents: number }>;
  /** Keys of campaigns that already ended: a new campaign needs a new key. */
  endedCampaignKeys?: string[];
  holdoutDays: string[];
};

export type ValidationResult = { ok: boolean; errors: string[]; warnings: string[]; plan?: Plan };

/** "2027-01-08T15:00" (Addis time), or a full ISO timestamp. */
export function parseDue(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?(?::\d{2}(?:\.\d+)?)?$/.exec(s.trim());
  if (m) return addisDate(Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? Number(m[4]) : 9, m[5] ? Number(m[5]) : 0);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function hasCycle(tasks: { id: string; dependsOn: string[] }[]): string | null {
  const graph = new Map(tasks.map((t) => [t.id, t.dependsOn]));
  const state = new Map<string, 1 | 2>();
  const visit = (id: string, path: string[]): string | null => {
    if (state.get(id) === 2) return null;
    if (state.get(id) === 1) return [...path, id].join(" → ");
    state.set(id, 1);
    for (const dep of graph.get(id) ?? []) {
      const c = visit(dep, [...path, id]);
      if (c) return c;
    }
    state.set(id, 2);
    return null;
  };
  for (const t of tasks) {
    const c = visit(t.id, []);
    if (c) return c;
  }
  return null;
}

/** Key-order independent (Postgres jsonb reorders keys), so an unchanged campaign always matches. */
export function offerHash(offer: unknown, window: unknown): string {
  return stableStringify({ offer: offer ?? null, window: window ?? null });
}

export function validatePlan(raw: unknown, ctx: ValidationContext): ValidationResult {
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, errors: parsed.error.issues.slice(0, 15).map((i) => `Schema: ${i.path.join(".")}: ${i.message}`), warnings: [] };
  }
  const plan = parsed.data;
  const errors: string[] = [];
  const warnings: string[] = [];
  const menuById = new Map(ctx.menu.map((m) => [m.id, m]));
  const calendarByDay = new Map(ctx.calendar.map((c) => [c.date, c]));
  const workstreams = new Set(plan.workstreams);
  const campaignKeys = new Map(plan.campaigns.map((c) => [c.key, c]));
  const menuForOffers = ctx.menu.map((m) => ({ ...m, neverDiscount: m.neverDiscount || ctx.goal.neverDiscountItemIds.includes(m.id) }));

  if (plan.workstreams.length === 0) errors.push("The plan needs at least one workstream.");
  if (plan.workstreams.length > 5) errors.push("Keep to at most 5 workstreams.");
  if (plan.tasks.length === 0) errors.push("The plan has no tasks.");
  if (plan.tasks.length > 60) errors.push("Too many tasks: plan at most 60 at a time (about two weeks).");

  // --- Campaigns and offers ---
  let newBudget = 0;
  for (const c of plan.campaigns) {
    const where = `Campaign ${c.key}`;
    if ((ctx.endedCampaignKeys ?? []).includes(c.key) && !ctx.existingCampaigns[c.key]) errors.push(`${where}: that key belonged to an offer that has ended; give a new campaign a new key.`);
    if (!workstreams.has(c.workstream)) errors.push(`${where}: workstream "${c.workstream}" isn't in the plan's workstreams.`);
    errors.push(...validateWindow(c.window).map((e) => `${where}: ${e}`));
    const start = /^\d{4}-\d{2}-\d{2}$/.test(c.startDate) ? dayKeyToDate(c.startDate) : null;
    const end = /^\d{4}-\d{2}-\d{2}$/.test(c.endDate) ? dayKeyToDate(c.endDate) : null;
    if (!start || !end) errors.push(`${where}: dates must be YYYY-MM-DD.`);
    else {
      if (end < start) errors.push(`${where}: ends before it starts.`);
      if (end.getTime() > ctx.goal.deadline.getTime()) errors.push(`${where}: runs past the goal's deadline.`);
      if (addisDayKey(end) < addisDayKey(ctx.now)) errors.push(`${where}: ends in the past.`);
    }
    for (const p of c.platforms) if (!ctx.usablePlatforms.includes(p)) errors.push(`${where}: ${p} isn't connected (use ${ctx.usablePlatforms.join(", ") || "no platform"}).`);
    // Serves the goal: an offer must run during the visits the goal counts.
    const overlapDays = c.window.days.filter((d) => ctx.goal.window.days.includes(d));
    const overlapHours = Math.min(c.window.endHour, ctx.goal.window.endHour) - Math.max(c.window.startHour, ctx.goal.window.startHour);
    if (c.offer && (overlapDays.length === 0 || overlapHours <= 0)) errors.push(`${where}: its window doesn't overlap the goal's window, so its redemptions wouldn't count toward the goal.`);

    if (c.offer) {
      const existing = ctx.existingCampaigns[c.key];
      const unchanged = existing && existing.offerHash === offerHash(c.offer, c.window);
      if (ctx.goal.offersPaused && !unchanged) errors.push(`${where}: new offers are paused because the goal is out of reach; propose options to the owner instead.`);
      const ev = evaluateOffer(c.offer, menuForOffers);
      if (!ev.ok) errors.push(...ev.errors.map((e) => `${where}: ${e}`));
      else {
        const budget = Math.round(c.budgetBirr * 100);
        if (budget < ev.unitCostCents) errors.push(`${where}: a budget of ${c.budgetBirr} birr doesn't cover even one redemption (${ev.unitCostCents / 100} birr each).`);
        if (!unchanged) newBudget += budget;
        else if (budget !== existing.budgetCents) newBudget += Math.max(0, budget - existing.budgetCents);
      }
    } else if (c.budgetBirr !== 0) {
      warnings.push(`Campaign ${c.key} has no offer, so its budget is ignored.`);
    }
  }
  const existingKept = plan.campaigns.filter((c) => ctx.existingCampaigns[c.key] && ctx.existingCampaigns[c.key].offerHash === offerHash(c.offer, c.window));
  const keptBudget = existingKept.reduce((s, c) => s + ctx.existingCampaigns[c.key].budgetCents, 0);
  const total = ctx.committedElsewhereCents + keptBudget + newBudget;
  if (total > ctx.goal.budgetCents) {
    errors.push(`Offers total ${(total / 100).toLocaleString("en-US")} birr, over the goal's budget of ${(ctx.goal.budgetCents / 100).toLocaleString("en-US")} birr.`);
  }

  // --- Tasks ---
  const ids = new Set<string>();
  for (const t of plan.tasks) {
    if (ids.has(t.id)) errors.push(`Task ids must be unique: ${t.id} appears twice.`);
    ids.add(t.id);
  }
  const postsPerDayPlatform = new Map<string, number>();
  for (const t of plan.tasks) {
    const where = `Task ${t.id} (${t.capability})`;
    const cap = capability(t.capability);
    if (!cap || !cap.inPlans) {
      errors.push(`${where}: unknown capability.`);
      continue;
    }
    if (cap.agent !== t.agent) errors.push(`${where}: must be done by ${cap.agent}, not ${t.agent}.`);
    if (!workstreams.has(t.workstream)) errors.push(`${where}: workstream "${t.workstream}" isn't in the plan.`);
    for (const d of t.dependsOn) if (!ids.has(d)) errors.push(`${where}: depends on unknown task ${d}.`);
    const due = parseDue(t.due);
    if (!due) {
      errors.push(`${where}: due must be YYYY-MM-DDTHH:mm.`);
      continue;
    }
    if (due.getTime() < ctx.now.getTime() - 60 * 60_000) errors.push(`${where}: due ${t.due} is in the past.`);
    if (due.getTime() > ctx.goal.deadline.getTime()) errors.push(`${where}: due after the goal's deadline.`);
    const inputs = t.inputs;
    const campaign = inputs.campaignKey ? campaignKeys.get(inputs.campaignKey) : undefined;
    if (inputs.campaignKey && !campaign && !ctx.existingCampaigns[inputs.campaignKey]) errors.push(`${where}: campaign ${inputs.campaignKey} isn't in the plan.`);

    if (t.capability === "create_offer") {
      if (!campaign || !campaign.offer) errors.push(`${where}: needs a campaignKey whose campaign has an offer.`);
    }
    if (t.capability === "broadcast_offer" && !campaign) errors.push(`${where}: needs a campaignKey.`);
    if (t.capability === "create_event") {
      if (!inputs.title || !inputs.hour || !inputs.capacity) errors.push(`${where}: needs title, hour and capacity.`);
      else if (inputs.hour < 7 || inputs.hour > 22 || inputs.capacity < 2 || inputs.capacity > 300) errors.push(`${where}: event hour or capacity out of range.`);
    }

    if (t.capability === "draft_post" || t.capability === "filming_brief") {
      const platforms = t.capability === "filming_brief" ? ["TIKTOK"] : inputs.platforms ?? [];
      if (t.capability === "draft_post" && platforms.length === 0) errors.push(`${where}: list at least one platform.`);
      for (const p of platforms) if (!ctx.usablePlatforms.includes(p)) errors.push(`${where}: ${p} isn't connected.`);
      if (t.capability === "draft_post" && (!inputs.postType || !inputs.timeSlot)) errors.push(`${where}: needs postType and timeSlot.`);
      if (inputs.postType === "OFFER" && !campaign?.offer && !ctx.existingCampaigns[inputs.campaignKey ?? ""]) errors.push(`${where}: an OFFER post needs a campaign with an offer.`);
      if (inputs.timeSlot && Math.abs(addisParts(due).hour - TIME_SLOT_HOURS[inputs.timeSlot]) > 2 && slotForHour(addisParts(due).hour) !== inputs.timeSlot) {
        warnings.push(`${where}: due time doesn't match its ${inputs.timeSlot.toLowerCase()} slot.`);
      }
      const items = inputs.menuItemIds ?? [];
      for (const id of items) {
        const m = menuById.get(id);
        if (!m) errors.push(`${where}: menu item ${id} doesn't exist.`);
        else if (!m.available) errors.push(`${where}: ${m.name} is sold out.`);
      }
      const day = addisDayKey(due);
      const cal = calendarByDay.get(day);
      if (cal?.fasting) {
        const notFasting = items.map((id) => menuById.get(id)).filter((m) => m && !m.fastingFriendly);
        if (notFasting.length) errors.push(`${where}: ${day} is a fasting day, but it features ${notFasting.map((m) => m!.name).join(", ")} (not fasting-friendly).`);
      }
      if (inputs.postType === "FASTING") {
        const notFasting = items.map((id) => menuById.get(id)).filter((m) => m && !m.fastingFriendly);
        if (notFasting.length) errors.push(`${where}: a fasting post can't feature ${notFasting.map((m) => m!.name).join(", ")}.`);
      }
      if (inputs.postType === "OFFER" && ctx.holdoutDays.includes(day)) errors.push(`${where}: ${day} is a holdout day with no offer posts (for measuring lift).`);
      if (campaign) {
        const cs = dayKeyToDate(campaign.startDate);
        const ce = dayKeyToDate(campaign.endDate);
        if (inputs.postType === "OFFER" && (due.getTime() < cs.getTime() - 3 * 86_400_000 || due.getTime() > ce.getTime() + 86_400_000)) {
          errors.push(`${where}: posts about campaign ${campaign.key} must go out while it runs (${campaign.startDate} to ${campaign.endDate}).`);
        }
      }
      for (const p of platforms) {
        const k = `${day}|${p}`;
        postsPerDayPlatform.set(k, (postsPerDayPlatform.get(k) ?? 0) + 1);
      }
    }
  }
  for (const [k, n] of postsPerDayPlatform) {
    const [day, p] = k.split("|");
    if (n > 2) errors.push(`${n} posts on ${p} on ${day}: at most 2 a day per platform, so customers aren't spammed.`);
  }
  const cycle = hasCycle(plan.tasks);
  if (cycle) errors.push(`Tasks depend on each other in a cycle: ${cycle}.`);
  for (const w of plan.workstreams) if (!plan.tasks.some((t) => t.workstream === w)) errors.push(`Workstream "${w}" has no tasks.`);

  // Offers must be approved before posts that advertise them.
  for (const t of plan.tasks) {
    if (t.capability !== "draft_post" || t.inputs.postType !== "OFFER" || !t.inputs.campaignKey) continue;
    if (ctx.existingCampaigns[t.inputs.campaignKey]) continue;
    const offerTask = plan.tasks.find((o) => o.capability === "create_offer" && o.inputs.campaignKey === t.inputs.campaignKey);
    if (!offerTask) errors.push(`Task ${t.id}: campaign ${t.inputs.campaignKey} has no create_offer task.`);
    else if (!t.dependsOn.includes(offerTask.id)) errors.push(`Task ${t.id}: must depend on ${offerTask.id} (the offer must be approved first).`);
  }

  // --- Checkpoints ---
  if (plan.checkpoints.length === 0) errors.push("Add at least one checkpoint with the redemptions you expect.");
  let last = -1;
  for (const c of [...plan.checkpoints].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(c.date) ? dayKeyToDate(c.date) : null;
    if (!d) errors.push(`Checkpoint ${c.date}: date must be YYYY-MM-DD.`);
    else if (d.getTime() > ctx.goal.deadline.getTime()) errors.push(`Checkpoint ${c.date}: after the deadline.`);
    if (c.expectedRedemptions < last) errors.push(`Checkpoints must be cumulative (never decreasing).`);
    last = c.expectedRedemptions;
  }

  // --- Coverage (advice) ---
  const horizonEnd = Math.max(...plan.tasks.map((t) => parseDue(t.due)?.getTime() ?? 0));
  for (const c of ctx.calendar) {
    if (c.holidays.length === 0) continue;
    const d = dayKeyToDate(c.date).getTime();
    if (d < ctx.now.getTime() || d > horizonEnd) continue;
    const covered = plan.tasks.some((t) => {
      const due = parseDue(t.due);
      return due && Math.abs(due.getTime() - d) <= 3 * 86_400_000 && (t.inputs.postType === "HOLIDAY" || (t.inputs.brief ?? "").toLowerCase().includes(c.holidays[0].split(" ")[0].toLowerCase()));
    });
    if (!covered) warnings.push(`${c.holidays.join(", ")} on ${c.date} isn't covered by any post.`);
  }
  if (!plan.campaigns.some((c) => c.offer) && Object.keys(ctx.existingCampaigns).length === 0) {
    warnings.push("No offer campaign: without codes, nothing counts toward the goal.");
  }

  return { ok: errors.length === 0, errors, warnings, plan };
}
