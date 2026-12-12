import { toCents } from "@/lib/money";
import { z } from "zod";
import { db } from "@/lib/db";
import type { Business, Goal, Member } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { runAgent } from "@/lib/ai/run";
import { sendMessage, type InlineKeyboard } from "@/lib/telegram/api";
import { contextBlock, menuContext, rulesAndNotes, todayContext, platformsContext, cheapestOfferCostCents } from "@/lib/agents/context";
import { offerWindowSchema, validateWindow, windowLabel, type OfferWindow } from "@/lib/attribution/offers";
import { addDays, addisParts, businessNow, dayKeyToDate, shortDate, addisDayKey, MS_DAY } from "@/lib/time";
import { assessFeasibility, countWindowDays } from "@/lib/goals/feasibility";
import { readBaseline } from "@/lib/goals/baseline";
import { birr } from "@/lib/money";
import { enqueue } from "@/lib/jobs/queue";

/**
 * The hiring chat (DESIGN.md "How Buna works", steps 1-4):
 * 1. The job, in the owner's words.  2. The why and what's off limits.
 * 3. The measure: target, deadline and budget, which the owner agrees (or changes).
 * 4. The baseline: Buna reads the starting point and pushes back on a target it can't reach.
 * The Manager writes the conversation; code validates every number and does the feasibility math.
 */

export const HIRING_PROMPT_VERSION = "manager.hiring@v3";

const hiringTurnSchema = z.object({
  reply: z.string().describe("Your message to the owner. Short, warm, one question at a time. Never state prices, offers, targets or budgets: code adds those."),
  why: z.string().nullable().describe("Why the goal matters, in the owner's words, if they said it"),
  limits: z.string().nullable().describe("What's off limits, if they said it"),
  neverDiscountItems: z.array(z.string()).describe("Menu item names the owner says must never be discounted"),
  window: offerWindowSchema.nullable().describe("When the counted visits happen: weekdays 0-6 (0 Sunday) and 24h hours. Ethiopian clock: '8 ሰዓት' is 14:00, '11 ሰዓት' is 17:00"),
  target: z.number().int().nullable().describe("Proposed or owner-requested number of extra customers"),
  deadline: z.string().nullable().describe("YYYY-MM-DD"),
  budgetBirr: z.number().int().nonnegative().nullable().describe("Discount budget in whole birr"),
  dailyCustomersEstimate: z.number().nullable().describe("Owner's rough number of customers in that window on a typical day today"),
  ownerAgrees: z.boolean().describe("True if the owner accepts what you proposed"),
});
export type HiringTurn = z.infer<typeof hiringTurnSchema>;

const SYSTEM = `You are Buna, an AI marketing employee hired by a café or restaurant in Addis Ababa. You are the Manager, the agent the owner talks to.
Right now you are in the hiring chat for a new goal, like a good new hire's first conversation: understand the job, ask why it matters and what's off limits, agree how success is measured, then check the starting point.
Rules:
- Reply in the owner's language (see CONTEXT_JSON.language: "am" means Amharic in Ethiopic script, "en" means English).
- Be brief: at most 3 short sentences. Ask one question at a time. No marketing jargon.
- Never write a price, an offer, a target number, a deadline or a budget in "reply": code adds those to your message.
- Owners may use Ethiopian clock time: "2 ሰዓት" is 8:00, "8 ሰዓት" is 14:00, "11 ሰዓት" is 17:00. Convert to 24h in "window".
- Only fill a field if the owner said it or you are proposing it in this turn. Leave others null.`;

async function turn(business: Business, goal: Goal, task: string, ownerText: string): Promise<HiringTurn> {
  const [menu, rules, platforms] = await Promise.all([menuContext(business.id), rulesAndNotes(business.id), platformsContext(business.id)]);
  const { output } = await runAgent({
    agent: "manager",
    purpose: `hiring_${task}`,
    promptVersion: HIRING_PROMPT_VERSION,
    businessId: business.id,
    goalId: goal.id,
    system: SYSTEM,
    prompt: [
      `TASK: hiring_${task}`,
      task === "job" && "The owner just told you the job. Acknowledge it in one sentence, then ask why it matters to them right now (rent, idle staff, a new item?) and whether anything is off limits, such as an item never to discount. Extract the window if they said one.",
      task === "why" && "The owner answered why and what's off limits. Extract why, limits and never-discount items. Then propose the measure: a target number of extra customers in the window, a deadline 4 to 8 weeks out, and a discount budget in birr. Your reply is one sentence acknowledging their reason; code writes the proposal.",
      task === "measure" && "You proposed a measure. The owner answered. If they accept, set ownerAgrees. If they want changes, extract the new target, deadline, budget or window and set ownerAgrees false; your reply acknowledges the change in one sentence.",
      task === "baseline" && "You asked for the starting point. Extract dailyCustomersEstimate (customers in the window on a typical day now). Your reply thanks them in one sentence.",
      contextBlock({
        language: business.language,
        cafe: business.name,
        today: todayContext(business),
        goal: { job: goal.jobText, why: goal.why, limits: goal.limits, window: goal.window, target: goal.target, deadline: goal.deadline?.toISOString().slice(0, 10) ?? null, budgetBirr: goal.budgetCents ? goal.budgetCents / 100 : null },
        menu: menu.map((m) => ({ name: m.name, priceBirr: m.priceBirr })),
        rules: rules.rules,
        platforms,
      }),
      `OWNER_MESSAGE: ${ownerText}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    schema: hiringTurnSchema,
    temperature: 0.3,
    inputs: { task, ownerText },
  });
  return output;
}

/** Where the hiring chat's replies go: a Telegram chat id, or a function (the web flow records the transcript only). */
export type HiringOut = string | ((text: string, keyboard?: InlineKeyboard) => Promise<void>);

async function say(out: HiringOut, text: string, keyboard?: InlineKeyboard): Promise<void> {
  if (typeof out === "string") await sendMessage(out, text, keyboard ? { keyboard } : {});
  else await out(text, keyboard);
}

export type TranscriptEntry = { role: "owner" | "buna"; text: string; step: "JOB" | "WHY" | "MEASURE" | "BASELINE" | "PLAN" };
export const HIRING_STEPS = ["JOB", "WHY", "MEASURE", "BASELINE", "PLAN"] as const;

function transcript(goal: Goal, role: "owner" | "buna", text: string, step: TranscriptEntry["step"]): Prisma.InputJsonValue {
  const prior = (goal.hiringTranscript ?? []) as TranscriptEntry[];
  return [...prior, { role, text, step }] as Prisma.InputJsonValue;
}

/** Validate a window from the model; fall back to the owner's whole opening hours. */
function cleanWindow(w: OfferWindow | null | undefined): OfferWindow | null {
  if (!w) return null;
  const parsed = offerWindowSchema.safeParse({ ...w, days: [...new Set(w.days)].sort() });
  if (!parsed.success || validateWindow(parsed.data).length) return null;
  return parsed.data;
}

const DEFAULT_WINDOW: OfferWindow = { days: [1, 2, 3, 4, 5], startHour: 14, endHour: 17 };

/** Code-side limits for a measure, whatever the model proposed. */
export function cleanMeasure(business: Business, t: { target?: number | null; deadline?: string | null; budgetBirr?: number | null }, prior: { target?: number | null; deadline?: Date | null; budgetCents?: number | null }) {
  const now = businessNow(business);
  let deadline = prior.deadline ?? addDays(now, 42);
  if (t.deadline && /^\d{4}-\d{2}-\d{2}$/.test(t.deadline)) {
    const d = dayKeyToDate(t.deadline);
    const days = (d.getTime() - now.getTime()) / MS_DAY;
    if (days >= 7 && days <= 120) deadline = new Date(d.getTime() + 23 * 3_600_000 + 59 * 60_000); // end of that day
  }
  let target = prior.target ?? 100;
  if (t.target && Number.isInteger(t.target) && t.target > 0 && t.target <= 5000) target = t.target;
  let budgetCents = prior.budgetCents ?? 300_000;
  if (t.budgetBirr && t.budgetBirr > 0 && t.budgetBirr <= 200_000) budgetCents = toCents(t.budgetBirr);
  return { target, deadline, budgetCents };
}

export function measureText(goal: { target: number | null; deadline: Date | null; budgetCents: number | null; window: unknown }): string {
  const w = offerWindowSchema.safeParse(goal.window);
  const label = w.success ? windowLabel(w.data) : "";
  return `${goal.target} extra customers${label ? ` (${label})` : ""} by ${goal.deadline ? shortDate(goal.deadline) : "?"}, counted by redeemed codes, within a ${birr(goal.budgetCents ?? 0)} discount budget`;
}

const measureKeyboard = (goalId: string): InlineKeyboard => ({
  inline_keyboard: [[{ text: "Agree", callback_data: `goal:${goalId}:agree`, style: "success" }, { text: "Change it", callback_data: `goal:${goalId}:change` }]],
});

export async function startGoal(business: Business, member: Member, chatId: HiringOut, jobText: string): Promise<Goal> {
  let goal = await db.goal.create({
    data: { businessId: business.id, jobText: jobText.slice(0, 1000), status: "HIRING", hiringStep: "WHY", startDate: businessNow(business), hiringTranscript: [{ role: "owner", text: jobText, step: "JOB" }] },
  });
  const t = await turn(business, goal, "job", jobText);
  const window = cleanWindow(t.window);
  goal = await db.goal.update({
    where: { id: goal.id },
    data: { window: window ?? undefined, hiringTranscript: transcript(goal, "buna", t.reply, "JOB") },
  });
  await say(chatId, t.reply);
  void member;
  return goal;
}

export async function continueHiring(business: Business, goal: Goal, chatId: HiringOut, text: string): Promise<void> {
  const stepNow = (goal.hiringStep === "DONE" ? "PLAN" : goal.hiringStep) as TranscriptEntry["step"];
  goal = await db.goal.update({ where: { id: goal.id }, data: { hiringTranscript: transcript(goal, "owner", text, stepNow) } });

  if (goal.hiringStep === "WHY") {
    const t = await turn(business, goal, "why", text);
    const menu = await db.menuItem.findMany({ where: { businessId: business.id } });
    const neverIds = t.neverDiscountItems
      .map((name) => menu.find((m) => m.name.toLowerCase() === name.toLowerCase() || m.nameAm === name || m.name.toLowerCase().includes(name.toLowerCase()))?.id)
      .filter((x): x is string => Boolean(x));
    const window = cleanWindow(t.window) ?? cleanWindow(goal.window as OfferWindow | null) ?? DEFAULT_WINDOW;
    const m = cleanMeasure(business, t, goal);
    const prev = (goal.constraints ?? {}) as { neverDiscountItemIds?: string[] };
    goal = await db.goal.update({
      where: { id: goal.id },
      data: {
        why: t.why ?? text.slice(0, 500),
        limits: t.limits,
        constraints: { ...prev, neverDiscountItemIds: [...new Set([...(prev.neverDiscountItemIds ?? []), ...neverIds])] },
        window,
        target: m.target,
        deadline: m.deadline,
        budgetCents: m.budgetCents,
        hiringStep: "MEASURE",
      },
    });
    const msg = `${t.reply}\n\nHere's how I'd measure it: ${measureText(goal)}.\nDoes that work for you?`;
    goal = await db.goal.update({ where: { id: goal.id }, data: { measureText: measureText(goal), hiringTranscript: transcript(goal, "buna", msg, "MEASURE") } });
    await say(chatId, msg, measureKeyboard(goal.id));
    return;
  }

  if (goal.hiringStep === "MEASURE") {
    const t = await turn(business, goal, "measure", text);
    if (t.ownerAgrees && !t.target && !t.deadline && !t.budgetBirr) {
      await agreeMeasure(business, goal, chatId);
      return;
    }
    const m = cleanMeasure(business, t, goal);
    const window = cleanWindow(t.window) ?? (goal.window as OfferWindow);
    goal = await db.goal.update({ where: { id: goal.id }, data: { target: m.target, deadline: m.deadline, budgetCents: m.budgetCents, window } });
    const msg = `${t.reply}\n\nUpdated: ${measureText(goal)}.\nDoes that work?`;
    goal = await db.goal.update({ where: { id: goal.id }, data: { measureText: measureText(goal), hiringTranscript: transcript(goal, "buna", msg, "MEASURE") } });
    await say(chatId, msg, measureKeyboard(goal.id));
    return;
  }

  if (goal.hiringStep === "BASELINE") {
    const t = await turn(business, goal, "baseline", text);
    const estimate = t.dailyCustomersEstimate && t.dailyCustomersEstimate > 0 && t.dailyCustomersEstimate < 5000 ? Math.round(t.dailyCustomersEstimate) : parseLooseNumber(text);
    if (estimate === null) {
      const ask = business.language === "am" ? "በግምት ስንት ደንበኞች? አንድ ቁጥር ብቻ በቂ ነው።" : "Roughly how many customers? A single number is fine, like 20.";
      await db.goal.update({ where: { id: goal.id }, data: { hiringTranscript: transcript(goal, "buna", ask, "BASELINE") } });
      await say(chatId, ask);
      return;
    }
    await finishBaseline(business, goal, chatId, estimate, t.reply);
  }
}

export function parseLooseNumber(text: string): number | null {
  const m = /(\d{1,4})/.exec(text.replace(/,/g, ""));
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 && n < 5000 ? n : null;
}

export async function agreeMeasure(business: Business, goal: Goal, chatId: HiringOut): Promise<void> {
  if (goal.hiringStep !== "MEASURE") return;
  goal = await db.goal.update({ where: { id: goal.id }, data: { hiringStep: "BASELINE", agreedAt: businessNow(business), hiringTranscript: transcript(goal, "owner", "Agreed.", "MEASURE") } });
  const w = offerWindowSchema.safeParse(goal.window);
  const platforms = await platformsContext(business.id);
  const connected = platforms.filter((p) => p.status === "CONNECTED");
  const reading = connected.length
    ? `I'll read your ${connected.map((p) => PLATFORM_NAME[p.platform] ?? p.platform).join(", ")} for past posts and followers.`
    : "None of your platforms are connected yet, so I'll start from your own estimate.";
  const msg = `Agreed. Now the starting point. ${reading}\nRoughly how many customers do you get ${w.success ? windowLabel(w.data) : "in that window"} on a typical day now?`;
  await db.goal.update({ where: { id: goal.id }, data: { hiringTranscript: transcript(goal, "buna", msg, "BASELINE") } });
  await say(chatId, msg);
}

export async function finishBaseline(business: Business, goal: Goal, chatId: HiringOut, dailyCustomersEstimate: number, leadIn?: string): Promise<void> {
  const baseline = await readBaseline(business, dailyCustomersEstimate);
  const w = (offerWindowSchema.safeParse(goal.window).data ?? DEFAULT_WINDOW) as OfferWindow;
  const start = businessNow(business);
  const deadline = goal.deadline ?? addDays(start, 42);
  const windowDays = countWindowDays(start, deadline, w.days, (d) => addisParts(d).weekday);
  const weeks = Math.max(1, Math.round((deadline.getTime() - start.getTime()) / (7 * MS_DAY)));
  const menu = await db.menuItem.findMany({ where: { businessId: business.id } });
  const neverIds = ((goal.constraints ?? {}) as { neverDiscountItemIds?: string[] }).neverDiscountItemIds ?? [];
  const usable = menu.map((m) => ({ ...m, neverDiscount: m.neverDiscount || neverIds.includes(m.id) }));
  const f = assessFeasibility({
    target: goal.target ?? 0,
    windowDays,
    weeks,
    audience: baseline.audience,
    dailyCustomersEstimate,
    budgetCents: goal.budgetCents ?? 0,
    cheapestUnitCostCents: cheapestOfferCostCents(usable),
  });
  goal = await db.goal.update({
    where: { id: goal.id },
    data: {
      baseline: baseline as unknown as Prisma.InputJsonValue,
      baselineIsEstimate: baseline.isEstimate,
      feasibility: f as unknown as Prisma.InputJsonValue,
      targetLow: f.low,
      targetHigh: f.high,
    },
  });

  if (f.feasible) {
    const msg = `${leadIn ? `${leadIn}\n\n` : ""}From what I can see, ${goal.target} is within reach: I expect about ${f.low}–${f.high}. I'll write the plan now and send it to you to approve.`;
    await db.goal.update({ where: { id: goal.id }, data: { hiringStep: "DONE", status: "PLANNING", hiringTranscript: transcript(goal, "buna", msg, "BASELINE") } });
    await say(chatId, msg);
    await enqueue({ type: "manager.plan", key: `plan:${goal.id}:first`, businessId: business.id, payload: { businessId: business.id, goalId: goal.id, trigger: "FIRST" } });
    return;
  }
  const msg = `${leadIn ? `${leadIn}\n\n` : ""}I want to be honest: ${goal.target} looks out of reach by ${shortDate(deadline)}, because ${f.explanation}. I can commit to ${f.low}–${f.high}. Shall I aim for ${f.high}?`;
  await db.goal.update({ where: { id: goal.id }, data: { hiringTranscript: transcript(goal, "buna", msg, "BASELINE") } });
  await say(chatId, msg, {
    inline_keyboard: [
      [{ text: `Aim for ${f.high}`, callback_data: `goal:${goal.id}:range`, style: "success" }],
      [{ text: `Keep ${goal.target} anyway`, callback_data: `goal:${goal.id}:keep` }],
    ],
  });
}

/** The owner chose after the feasibility check: take the committed range, or keep the target. */
export async function resolveTarget(business: Business, goal: Goal, chatId: HiringOut, choice: "range" | "keep"): Promise<void> {
  if (goal.status !== "HIRING") return;
  const target = choice === "range" && goal.targetHigh ? goal.targetHigh : goal.target;
  goal = await db.goal.update({ where: { id: goal.id }, data: { target, hiringStep: "DONE", status: "PLANNING" } });
  goal = await db.goal.update({ where: { id: goal.id }, data: { measureText: measureText(goal) } });
  const msg =
    choice === "range"
      ? `Done: ${measureText(goal)}. I'll write the plan now.`
      : `Understood, we'll aim for ${target}. I'll tell you honestly every day how likely it looks. Writing the plan now.`;
  await db.goal.update({ where: { id: goal.id }, data: { hiringTranscript: transcript(goal, "owner", choice === "range" ? `Aim for ${target}` : `Keep ${target}`, "BASELINE") } });
  const g2 = await db.goal.findUniqueOrThrow({ where: { id: goal.id } });
  await db.goal.update({ where: { id: goal.id }, data: { hiringTranscript: transcript(g2, "buna", msg, "BASELINE") } });
  await say(chatId, msg);
  await enqueue({ type: "manager.plan", key: `plan:${goal.id}:first`, businessId: business.id, payload: { businessId: business.id, goalId: goal.id, trigger: "FIRST" } });
}

export function goalDayKey(d: Date): string {
  return addisDayKey(d);
}


/**
 * Go back to an earlier step of the hiring chat (the web flow's "Back"). The transcript is cut
 * to where that step began, later answers are cleared, and Buna asks that step's question again.
 * A plan already waiting for approval is withdrawn, since the goal it was written for changed.
 */
const PLATFORM_NAME: Record<string, string> = { TELEGRAM: "Telegram", FACEBOOK: "Facebook", INSTAGRAM: "Instagram", TIKTOK: "TikTok" };

export async function rewindHiring(business: Business, goal: Goal, to: "WHY" | "MEASURE" | "BASELINE", out: HiringOut): Promise<Goal> {
  if (!["HIRING", "PLANNING"].includes(goal.status)) throw new Error("This goal is already running; changes to it go through the owner's approval.");
  const order = HIRING_STEPS;
  const entries = (goal.hiringTranscript ?? []) as TranscriptEntry[];
  const cut = entries.findIndex((e) => order.indexOf(e.step) >= order.indexOf(to) && !(to === "WHY" && e.step === "JOB"));
  let kept = cut < 0 ? entries : entries.slice(0, cut);
  // Keep Buna's question that opens the step (it belongs to the step before).
  if (to === "MEASURE") kept = entries.filter((e) => order.indexOf(e.step) < order.indexOf("MEASURE"));
  const pending = await db.plan.findMany({ where: { goalId: goal.id, status: "PENDING_APPROVAL" } });
  for (const p of pending) {
    await db.plan.update({ where: { id: p.id }, data: { status: "REJECTED" } });
    await db.approval.updateMany({ where: { businessId: business.id, status: "PENDING", payload: { path: ["planId"], equals: p.id } }, data: { status: "REJECTED", changeNote: "The owner went back to change the brief" } });
  }
  const data: Prisma.GoalUpdateInput = { status: "HIRING", hiringStep: to, hiringTranscript: kept as unknown as Prisma.InputJsonValue };
  if (to === "WHY") Object.assign(data, { why: null, limits: null, measureText: null, agreedAt: null, baseline: Prisma.DbNull, feasibility: Prisma.DbNull });
  if (to === "MEASURE") Object.assign(data, { agreedAt: null, baseline: Prisma.DbNull, feasibility: Prisma.DbNull });
  if (to === "BASELINE") Object.assign(data, { baseline: Prisma.DbNull, feasibility: Prisma.DbNull });
  goal = await db.goal.update({ where: { id: goal.id }, data });
  if (to === "MEASURE") {
    const msg = `Let's look at the measure again: ${measureText(goal)}.\nDoes that work for you?`;
    goal = await db.goal.update({ where: { id: goal.id }, data: { hiringTranscript: transcript(goal, "buna", msg, "MEASURE") } });
    await say(out, msg, measureKeyboard(goal.id));
  } else if (to === "BASELINE") {
    const w = offerWindowSchema.safeParse(goal.window);
    const msg = `Let's redo the starting point. Roughly how many customers do you get ${w.success ? windowLabel(w.data) : "in that window"} on a typical day now?`;
    goal = await db.goal.update({ where: { id: goal.id }, data: { hiringTranscript: transcript(goal, "buna", msg, "BASELINE") } });
    await say(out, msg);
  }
  return goal;
}
