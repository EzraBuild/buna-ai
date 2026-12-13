import { z } from "zod";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { registerCapability, type ExecContext } from "@/lib/runtime/policy";
import { campaignPlanSchema } from "@/lib/runtime/plan-schema";
import { evaluateOffer, maxRedemptionsFor, windowLabel, offerSpecSchema } from "@/lib/attribution/offers";
import { committedBudgetCents } from "@/lib/runtime/approvals";
import { shortId } from "@/lib/crypto";
import { addDays, businessNow, dayKeyToDate, shortDate, MS_HOUR, addisParts, dayTimeLabel } from "@/lib/time";
import { birr } from "@/lib/money";
import { notifyOwner } from "@/lib/notify";
import { sendMarketing, canMarketTo } from "@/lib/customers/marketing";
import { deepLink } from "@/lib/telegram/api";
import { activatePlan } from "@/lib/runtime/plans";
import { reserveBudget } from "@/lib/runtime/budget";

/**
 * What each external capability does, and the code checks the policy gate runs first.
 * Registered with the gate; nothing here is called directly by an agent.
 */

const createOfferInput = z.object({ goalId: z.string(), planId: z.string().nullable(), campaign: campaignPlanSchema, why: z.string().nullable().optional() });

async function offerChecks(ctx: ExecContext, raw: Record<string, unknown>) {
  const parsed = createOfferInput.safeParse(raw);
  if (!parsed.success) return { errors: [`Invalid offer input: ${parsed.error.issues[0]?.message}`] };
  const { goalId, campaign } = parsed.data;
  const goal = await db.goal.findUnique({ where: { id: goalId } });
  if (!goal || goal.businessId !== ctx.business.id) return { errors: ["Goal not found."] };
  if (!["ACTIVE", "PLANNING"].includes(goal.status)) return { errors: [`The goal is ${goal.status.toLowerCase()}.`] };
  if (!campaign.offer) return { errors: ["This campaign has no offer."] };
  const errors: string[] = [];
  if (goal.offersPaused) errors.push("New offers are paused: the goal is out of reach.");
  const menu = await db.menuItem.findMany({ where: { businessId: ctx.business.id } });
  const never = ((goal.constraints ?? {}) as { neverDiscountItemIds?: string[] }).neverDiscountItemIds ?? [];
  const ev = evaluateOffer(campaign.offer, menu.map((m) => ({ ...m, neverDiscount: m.neverDiscount || never.includes(m.id) })));
  if (!ev.ok) return { errors: [...errors, ...ev.errors] };
  const budgetCents = Math.round(campaign.budgetBirr * 100);
  if (budgetCents < ev.unitCostCents) errors.push("The budget doesn't cover one redemption.");
  const committed = await committedBudgetCents(goal.id, campaign.key);
  if (goal.budgetCents !== null && committed + budgetCents > goal.budgetCents) {
    errors.push(`This offer needs ${birr(budgetCents)}, but only ${birr(Math.max(0, goal.budgetCents - committed))} of the ${birr(goal.budgetCents)} budget is left.`);
  }
  const end = dayKeyToDate(campaign.endDate);
  if (goal.deadline && end > goal.deadline) errors.push("The offer runs past the goal's deadline.");
  if (end < businessNow(ctx.business)) errors.push("The offer's dates are in the past.");
  return { errors, goal, ev, budgetCents, campaign };
}

registerCapability("create_offer", {
  check: async (ctx, input) => (await offerChecks(ctx, input)).errors,
  describe: async (ctx, input) => {
    const r = await offerChecks(ctx, input);
    const c = createOfferInput.parse(input).campaign;
    const now = businessNow(ctx.business);
    const start = dayKeyToDate(c.startDate);
    const startAt = new Date(start.getTime() + c.window.startHour * MS_HOUR);
    const expiresAt = new Date(Math.max(now.getTime() + 2 * MS_HOUR, Math.min(now.getTime() + 24 * MS_HOUR, startAt.getTime() - 5 * MS_HOUR)));
    return {
      title: "New offer",
      summary: `${r.ev && r.ev.ok ? r.ev.offerText : c.name}, ${windowLabel(c.window)}, ${shortDate(start)}–${shortDate(dayKeyToDate(c.endDate))}`,
      why: (input.why as string | undefined) ?? c.name,
      costCents: r.budgetCents ?? null,
      expiresAt,
    };
  },
  execute: async (ctx, input) => {
    const r = await offerChecks(ctx, input);
    if (r.errors.length || !r.ev || !r.ev.ok || !r.campaign || !r.goal) throw new Error(r.errors.join(" ") || "Offer check failed");
    const c = r.campaign;
    const goalId = r.goal.id;
    const ev = r.ev;
    const budgetCents = r.budgetCents!;
    const start = dayKeyToDate(c.startDate);
    const end = new Date(dayKeyToDate(c.endDate).getTime() + 24 * MS_HOUR - 1);
    const item = await db.menuItem.findUnique({ where: { id: c.offer!.itemId } });
    const baseWord = (item?.name.split(/\s+/)[0] ?? "BUNA").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 12) || "BUNA";
    // One transaction: the budget is reserved with a conditional UPDATE and the offer is created,
    // or neither happens. Concurrent offers queue on the goal row and can't overspend.
    return db.$transaction(async (tx) => {
      const existing = await tx.campaign.findFirst({ where: { goalId, planKey: c.key, status: { in: ["ACTIVE", "PAUSED"] } } });
      if (existing) return { campaignId: existing.id, reused: true };
      await reserveBudget(tx, goalId, budgetCents);
      let codeWord = baseWord;
      for (let i = 2; await tx.campaign.findFirst({ where: { businessId: ctx.business.id, codeWord, status: "ACTIVE" } }); i++) codeWord = `${baseWord}${i}`;
      const campaign = await tx.campaign.create({
        data: {
          businessId: ctx.business.id,
          goalId,
          planId: (input.planId as string | null) ?? null,
          planKey: c.key,
          shortCode: shortId(6),
          name: c.name,
          workstream: c.workstream,
          offerType: c.offer!.type,
          offer: c.offer as Prisma.InputJsonValue,
          offerText: ev.offerText,
          window: c.window as Prisma.InputJsonValue,
          startsAt: start,
          endsAt: end,
          budgetCents,
          unitCostCents: ev.unitCostCents,
          maxRedemptions: maxRedemptionsFor(budgetCents, ev.unitCostCents),
          codeWord: c.platforms.includes("TIKTOK") ? codeWord : null,
          status: "ACTIVE",
          approvalId: ctx.approvalId,
        },
      });
      const prefix: Record<string, string> = { FACEBOOK: "fb", INSTAGRAM: "ig", TIKTOK: "tt", TELEGRAM: "tg" };
      for (const p of c.platforms) {
        if (p === "TELEGRAM") continue; // Telegram channel posts get one link per post, at publishing
        await tx.offerLink.create({ data: { businessId: ctx.business.id, campaignId: campaign.id, platform: p, startParam: `${prefix[p]}_${campaign.shortCode}` } });
      }
      return { campaignId: campaign.id, offerText: ev.offerText, maxRedemptions: campaign.maxRedemptions };
    }, { maxWait: 20_000, timeout: 30_000 });
  },
});

registerCapability("publish_post", {
  check: async (ctx, input) => {
    const { publishChecks } = await import("@/lib/content/publish");
    return publishChecks(ctx.business, String(input.postId));
  },
  execute: async (ctx, input) => {
    const { publishPost } = await import("@/lib/content/publish");
    return publishPost(ctx.business, String(input.postId));
  },
});

const goalChangeInput = z.object({ goalId: z.string(), target: z.number().int().positive().nullable().optional(), deadline: z.string().nullable().optional(), budgetCents: z.number().int().positive().nullable().optional() });

registerCapability("change_goal", {
  check: async (ctx, raw) => {
    const p = goalChangeInput.safeParse(raw);
    if (!p.success) return ["Invalid goal change."];
    const goal = await db.goal.findUnique({ where: { id: p.data.goalId } });
    if (!goal || goal.businessId !== ctx.business.id) return ["Goal not found."];
    const errors: string[] = [];
    if (p.data.budgetCents) {
      const committed = await committedBudgetCents(goal.id);
      if (p.data.budgetCents < committed) errors.push(`The budget can't go below what's already committed (${birr(committed)}).`);
    }
    if (p.data.deadline && dayKeyToDate(p.data.deadline) < addDays(businessNow(ctx.business), 1)) errors.push("The new deadline must be in the future.");
    return errors;
  },
  describe: async (ctx, raw) => {
    const p = goalChangeInput.parse(raw);
    const goal = await db.goal.findUniqueOrThrow({ where: { id: p.goalId } });
    const parts = [
      p.target ? `target ${goal.target} → ${p.target}` : null,
      p.deadline ? `deadline ${goal.deadline ? shortDate(goal.deadline) : "?"} → ${shortDate(dayKeyToDate(p.deadline))}` : null,
      p.budgetCents ? `budget ${birr(goal.budgetCents ?? 0)} → ${birr(p.budgetCents)}` : null,
    ].filter(Boolean);
    return { title: "Change the goal", summary: parts.join(", "), costCents: null, expiresAt: addDays(businessNow(ctx.business), 2) };
  },
  execute: async (ctx, raw) => {
    const p = goalChangeInput.parse(raw);
    const data: Prisma.GoalUpdateInput = {};
    if (p.target) data.target = p.target;
    if (p.deadline) data.deadline = new Date(dayKeyToDate(p.deadline).getTime() + 24 * MS_HOUR - 60_000);
    if (p.budgetCents) data.budgetCents = p.budgetCents;
    if (p.budgetCents || p.target || p.deadline) data.offersPaused = false;
    const goal = await db.goal.update({ where: { id: p.goalId }, data });
    const { measureText } = await import("@/lib/agents/manager/hiring");
    await db.goal.update({ where: { id: goal.id }, data: { measureText: measureText(goal), offTrackStreak: 0 } });
    return { goalId: goal.id };
  },
});

const planInput = z.object({ planId: z.string() });
for (const name of ["activate_plan", "activate_first_plan"] as const) {
  registerCapability(name, {
    check: async (ctx, raw) => {
      const p = planInput.safeParse(raw);
      if (!p.success) return ["Invalid plan id."];
      const plan = await db.plan.findUnique({ where: { id: p.data.planId } });
      if (!plan || plan.businessId !== ctx.business.id) return ["Plan not found."];
      if (!["PENDING_APPROVAL", "DRAFT"].includes(plan.status)) return [`The plan is ${plan.status.toLowerCase()}.`];
      return [];
    },
    describe: async (ctx, raw) => {
      const plan = await db.plan.findUniqueOrThrow({ where: { id: planInput.parse(raw).planId } });
      const { planApprovalSummary } = await import("@/lib/runtime/plan-text");
      return { ...(await planApprovalSummary(plan.id)), expiresAt: addDays(businessNow(ctx.business), 2) };
    },
    execute: async (_ctx, raw) => activatePlan(planInput.parse(raw).planId),
  });
}

const broadcastInput = z.object({ campaignId: z.string(), text: z.string().min(5).max(800) });
registerCapability("broadcast_offer", {
  check: async (ctx, raw) => {
    const p = broadcastInput.safeParse(raw);
    if (!p.success) return ["Invalid broadcast."];
    const c = await db.campaign.findUnique({ where: { id: p.data.campaignId } });
    if (!c || c.businessId !== ctx.business.id || c.status !== "ACTIVE") return ["The campaign isn't running."];
    const { checkCaption } = await import("@/lib/content/guards");
    const spec = offerSpecSchema.safeParse(c.offer);
    const check = checkCaption(p.data.text, { allowedCents: [], offer: spec.success ? spec.data : null, offerText: c.offerText });
    return check.errors;
  },
  describe: async (ctx, raw) => {
    const p = broadcastInput.parse(raw);
    const n = await db.customer.count({ where: { businessId: ctx.business.id, marketingConsent: true, botBlocked: false, holdout: false } });
    return { title: "Message every opted-in customer", summary: `${n} customers: "${p.text.slice(0, 160)}"`, expiresAt: addDays(businessNow(ctx.business), 1) };
  },
  execute: async (ctx, raw) => {
    const p = broadcastInput.parse(raw);
    const c = await db.campaign.findUniqueOrThrow({ where: { id: p.campaignId } });
    const link = await db.offerLink.upsert({
      where: { startParam: `bc_${c.shortCode}` },
      create: { businessId: ctx.business.id, campaignId: c.id, platform: "TELEGRAM", startParam: `bc_${c.shortCode}` },
      update: {},
    });
    // The holdout group never gets offers pushed to them: they're how Buna measures lift (as for win-back).
    const customers = await db.customer.findMany({ where: { businessId: ctx.business.id, marketingConsent: true, botBlocked: false, holdout: false } });
    let sent = 0;
    for (const cu of customers) {
      if (!canMarketTo(cu)) continue;
      const r = await sendMarketing(cu.id, `${p.text}\n\n${c.offerText}`, { inline_keyboard: [[{ text: "Get my code", url: deepLink(link.startParam) }]] });
      if (r === "sent") sent++;
      if (sent % 25 === 0) await new Promise((res) => setTimeout(res, 1100));
    }
    return { sent, eligible: customers.length };
  },
});

registerCapability("enable_winback", {
  describe: async (ctx) => {
    const n = await db.customer.count({ where: { businessId: ctx.business.id, marketingConsent: true, holdout: false } });
    return { title: "Turn on win-back", summary: `Opted-in customers who haven't visited in 30 days get one come-back offer (at most one a month). ${n} customers are eligible over time; ${ctx.business.holdoutPercent}% are held out to measure lift.`, expiresAt: addDays(businessNow(ctx.business), 2) };
  },
  execute: async (ctx) => {
    await db.business.update({ where: { id: ctx.business.id }, data: { winbackEnabled: true } });
    return { winbackEnabled: true };
  },
});

const eventInput = z.object({ title: z.string().min(3).max(80), startsAt: z.string(), capacity: z.number().int().min(2).max(300), description: z.string().max(500).nullable().optional(), goalId: z.string().nullable().optional() });
registerCapability("create_event", {
  check: async (ctx, raw) => {
    const p = eventInput.safeParse(raw);
    if (!p.success) return ["Invalid event."];
    if (new Date(p.data.startsAt) < businessNow(ctx.business)) return ["The event is in the past."];
    return [];
  },
  describe: async (ctx, raw) => {
    const p = eventInput.parse(raw);
    return { title: "New event", summary: `${p.title}, ${dayTimeLabel(new Date(p.startsAt))} ${shortDate(new Date(p.startsAt))}, ${p.capacity} places, RSVPs through the bot`, expiresAt: addDays(businessNow(ctx.business), 2) };
  },
  execute: async (ctx, raw) => {
    const p = eventInput.parse(raw);
    const ev = await db.event.create({ data: { businessId: ctx.business.id, goalId: p.goalId ?? null, title: p.title, description: p.description ?? null, startsAt: new Date(p.startsAt), capacity: p.capacity, shortCode: shortId(6) } });
    return { eventId: ev.id, rsvpLink: deepLink(`ev_${ev.shortCode}`) };
  },
});

const reschedInput = z.object({ postId: z.string(), scheduledAt: z.string(), reason: z.string() });
registerCapability("reschedule_post", {
  check: async (ctx, raw) => {
    const p = reschedInput.safeParse(raw);
    if (!p.success) return ["Invalid reschedule."];
    const post = await db.post.findUnique({ where: { id: p.data.postId } });
    if (!post || post.businessId !== ctx.business.id) return ["Post not found."];
    if (!["DRAFT", "PENDING_APPROVAL", "APPROVED", "PAUSED"].includes(post.status)) return ["Only scheduled posts can move."];
    return [];
  },
  describe: async (_ctx, raw) => {
    const p = reschedInput.parse(raw);
    return { title: "Move a post", summary: `to ${dayTimeLabel(new Date(p.scheduledAt))}`, why: p.reason };
  },
  execute: async (_ctx, raw) => {
    const p = reschedInput.parse(raw);
    await db.post.update({ where: { id: p.postId }, data: { scheduledAt: new Date(p.scheduledAt) } });
    return { moved: p.postId };
  },
});

registerCapability("send_brief", {
  execute: async (ctx, input) => {
    const sent = await notifyOwner(ctx.business.id, String(input.text), { kind: "brief" });
    return { sent: sent.length };
  },
});

const oneCustomer = z.object({ customerId: z.string(), campaignId: z.string() });
async function winbackChecks(ctx: ExecContext, raw: Record<string, unknown>, kind: "winback" | "birthday") {
  const p = oneCustomer.safeParse(raw);
  if (!p.success) return ["Invalid input."];
  const c = await db.customer.findUnique({ where: { id: p.data.customerId } });
  if (!c || c.businessId !== ctx.business.id) return ["Customer not found."];
  const errors: string[] = [];
  if (!canMarketTo(c)) errors.push("This customer hasn't opted in to offers.");
  const now = businessNow(ctx.business);
  if (kind === "winback") {
    if (!ctx.business.winbackEnabled) errors.push("Win-back is off.");
    if (c.holdout) errors.push("This customer is in the holdout group.");
    if (c.lastWinbackAt && now.getTime() - c.lastWinbackAt.getTime() < 30 * 24 * MS_HOUR) errors.push("They already got a win-back offer this month.");
    if (!c.lastVisitAt || now.getTime() - c.lastVisitAt.getTime() < 30 * 24 * MS_HOUR) errors.push("They visited in the last 30 days.");
  } else {
    if (!ctx.business.birthdayEnabled) errors.push("Birthday offers are off.");
    if (c.birthMonth !== addisParts(now).month) errors.push("It isn't their birth month.");
    if (c.lastBirthdayYear === addisParts(now).year) errors.push("They already got this year's birthday offer.");
  }
  const camp = await db.campaign.findUnique({ where: { id: p.data.campaignId } });
  if (!camp || camp.status !== "ACTIVE") errors.push("The offer isn't running.");
  return errors;
}

for (const kind of ["winback", "birthday"] as const) {
  registerCapability(kind === "winback" ? "send_winback_message" : "send_birthday_offer", {
    check: (ctx, raw) => winbackChecks(ctx, raw, kind),
    execute: async (ctx, raw) => {
      const p = oneCustomer.parse(raw);
      const camp = await db.campaign.findUniqueOrThrow({ where: { id: p.campaignId } });
      const link = await db.offerLink.upsert({
        where: { startParam: `${kind === "winback" ? "wb" : "bd"}_${camp.shortCode}` },
        create: { businessId: ctx.business.id, campaignId: camp.id, platform: "TELEGRAM", startParam: `${kind === "winback" ? "wb" : "bd"}_${camp.shortCode}` },
        update: {},
      });
      const c = await db.customer.findUniqueOrThrow({ where: { id: p.customerId } });
      const text =
        kind === "winback"
          ? `We miss you at ${ctx.business.name}, ${c.firstName ?? "friend"}! Here's something to welcome you back: ${camp.offerText}.`
          : `Happy birthday month from ${ctx.business.name}, ${c.firstName ?? "friend"}! 🎉 Your treat: ${camp.offerText}.`;
      const r = await sendMarketing(c.id, `${text}\nSend /stop if you'd rather not get offers.`, { inline_keyboard: [[{ text: "Get my code", url: deepLink(link.startParam) }]] });
      const now = businessNow(ctx.business);
      await db.customer.update({ where: { id: c.id }, data: kind === "winback" ? { lastWinbackAt: now } : { lastBirthdayYear: addisParts(now).year } });
      return { result: r };
    },
  });
}

registerCapability("public_complaint_reply", {
  check: async () => ["Public replies aren't supported through the platform APIs Buna uses. Buna hands the complaint to you to answer in the app."],
  execute: async () => null,
});

// --- Concierge tools ---
registerCapability("concierge_answer", {
  execute: async (ctx, input) => {
    const { sendMessage } = await import("@/lib/telegram/api");
    const c = await db.customer.findUniqueOrThrow({ where: { id: String(input.customerId) } });
    if (c.businessId !== ctx.business.id) throw new Error("Customer of another business");
    await sendMessage(c.telegramUserId, String(input.text));
    const { logMessage } = await import("@/lib/customers/conversations");
    if (input.conversationId) await logMessage(ctx.business, String(input.conversationId), "bot", String(input.text), { concierge: true });
    return { sent: true };
  },
});

const bookingInput = z.object({ customerId: z.string(), name: z.string().min(1).max(60), startsAt: z.string(), partySize: z.number().int().min(1).max(50), notes: z.string().max(300).nullable().optional() });
registerCapability("request_booking", {
  check: async (ctx, raw) => {
    const p = bookingInput.safeParse(raw);
    if (!p.success) return ["Invalid booking."];
    const { bookingRuleErrors } = await import("@/lib/customers/bookings");
    return bookingRuleErrors(ctx.business, new Date(p.data.startsAt), p.data.partySize);
  },
  execute: async (ctx, raw) => {
    const p = bookingInput.parse(raw);
    const { createBookingRequest } = await import("@/lib/customers/bookings");
    return createBookingRequest(ctx.business, p.customerId, p.name, new Date(p.startsAt), p.partySize, p.notes ?? null);
  },
});

registerCapability("handoff", {
  execute: async (ctx, input) => {
    const conv = await db.conversation.findUniqueOrThrow({ where: { id: String(input.conversationId) }, include: { customer: true } });
    if (conv.businessId !== ctx.business.id || !conv.customer) throw new Error("Conversation not found");
    const { handOff } = await import("@/lib/customers/conversations");
    await handOff(ctx.business, conv.customer, conv, String(input.reason ?? "question"));
    return { handedOff: conv.id };
  },
});

registerCapability("post_insight", {
  execute: async (ctx, input) => {
    const dedupeKey = (input.dedupeKey as string | undefined) ?? null;
    if (dedupeKey) {
      const existing = await db.boardItem.findUnique({ where: { businessId_dedupeKey: { businessId: ctx.business.id, dedupeKey } } });
      if (existing) return { boardItemId: existing.id, duplicate: true };
    }
    const item = await db.boardItem.create({
      data: {
        businessId: ctx.business.id,
        goalId: (input.goalId as string | undefined) ?? null,
        fromAgent: ctx.actor,
        kind: (input.kind as "INSIGHT" | "HANDOFF" | "RETURN" | undefined) ?? "INSIGHT",
        title: String(input.title).slice(0, 200),
        body: String(input.body).slice(0, 2000),
        data: (input.data ?? undefined) as Prisma.InputJsonValue | undefined,
        fromCustomer: ctx.actor === "concierge",
        dedupeKey,
      },
    });
    return { boardItemId: item.id };
  },
});
