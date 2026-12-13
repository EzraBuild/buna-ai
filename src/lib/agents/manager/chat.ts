import { toCents } from "@/lib/money";
import { z } from "zod";
import { db } from "@/lib/db";
import type { Business, Member } from "@/generated/prisma/client";
import { runAgent } from "@/lib/ai/run";
import { sendMessage } from "@/lib/telegram/api";
import { t } from "@/lib/telegram/messages";
import { normalizeCode } from "@/lib/crypto";
import { staffRedeem } from "@/lib/attribution/redeem";
import { contextBlock, menuContext, rulesAndNotes, todayContext } from "@/lib/agents/context";
import { startGoal, continueHiring, measureText } from "@/lib/agents/manager/hiring";
import { shortDate } from "@/lib/time";
import { birr } from "@/lib/money";
import { enqueue } from "@/lib/jobs/queue";

/**
 * Everything the owner types goes to the Manager: commands first (in code), then the hiring
 * chat if a goal is being agreed, then the Manager decides what the message is.
 */

export const OWNER_CHAT_PROMPT_VERSION = "manager.owner_chat@v2";

const intentSchema = z.object({
  intent: z.enum(["NEW_GOAL", "NOTE", "RULE", "QUESTION", "GOAL_CHANGE", "OTHER"]),
  noteText: z.string().nullable().describe("For NOTE or RULE: the note in one clear sentence"),
  changesPlan: z.boolean().describe("For NOTE: true if it should change upcoming posts or offers (an item out of stock, a closed day, a new item)"),
  soldOutItems: z.array(z.string()).describe("Menu item names the owner says are sold out or unavailable"),
  backInStockItems: z.array(z.string()).describe("Menu item names the owner says are available again"),
  goalChange: z
    .object({ target: z.number().int().nullable(), deadline: z.string().nullable(), budgetBirr: z.number().nullable() })
    .nullable()
    .describe("For GOAL_CHANGE: what the owner wants changed"),
  reply: z.string().describe("Your reply to the owner, in their language, at most 3 sentences. For QUESTION, answer only from CONTEXT_JSON; if it's not there, say you don't know yet."),
});

const SYSTEM = `You are Buna, an AI marketing employee for a café in Addis Ababa. You are the Manager, the agent the owner talks to in Telegram.
Decide what the owner's message is:
- NEW_GOAL: they want you to work toward a business result ("more people in the afternoons", "sell more of the new juice").
- NOTE: a fact about today or the near future ("we're out of avocado juice", "closed Sunday", "new item: mango juice").
- RULE: a standing instruction ("never discount kitfo", "no posts before 8 am").
- QUESTION: they ask about progress, the plan, results.
- GOAL_CHANGE: they want to change the target, deadline or budget of the current goal.
- OTHER: anything else (greetings, thanks).
Reply in the owner's language (CONTEXT_JSON.language). Never invent numbers, prices or offers.`;

async function classify(business: Business, text: string) {
  const [menu, rules] = await Promise.all([menuContext(business.id), rulesAndNotes(business.id)]);
  const goal = await db.goal.findFirst({ where: { businessId: business.id, status: { in: ["ACTIVE", "PLANNING", "REVIEW"] } }, orderBy: { createdAt: "desc" } });
  // Fresh numbers, not the Analyst's last cached forecast: a code redeemed a minute ago counts.
  const { computeForecast } = await import("@/lib/analytics/metrics");
  const fresh = goal?.status === "ACTIVE" ? await computeForecast(business, goal) : null;
  const forecast = fresh ? { progress: fresh.progress, probability: fresh.probability, expectedAtDeadline: fresh.expectedAtDeadline, status: fresh.status } : goal?.lastForecast;
  const { output } = await runAgent({
    agent: "manager",
    purpose: "owner_message",
    promptVersion: OWNER_CHAT_PROMPT_VERSION,
    businessId: business.id,
    goalId: goal?.id,
    system: SYSTEM,
    prompt: [
      "TASK: owner_message",
      contextBlock({
        language: business.language,
        cafe: business.name,
        today: todayContext(business),
        goal: goal
          ? { job: goal.jobText, measure: goal.measureText, status: goal.status, forecast, deadline: goal.deadline?.toISOString().slice(0, 10) }
          : null,
        menu: menu.map((m) => ({ name: m.name, available: m.available })),
        rules: rules.rules,
        recentNotes: rules.notes.slice(0, 5),
      }),
      `OWNER_MESSAGE: ${text}`,
    ].join("\n\n"),
    schema: intentSchema,
    temperature: 0.2,
    inputs: { text },
  });
  return { output, goal };
}

/** `messageKey` names the owner's message (its job), so a retried job replays the same redemption answer. */
export async function handleOwnerText(business: Business, member: Member, chatId: string, text: string, messageKey: string) {
  const trimmed = text.trim();

  // An owner at the counter can redeem codes too.
  if (trimmed.length <= 8 && normalizeCode(trimmed)) {
    await sendMessage(chatId, await staffRedeem(business, member, trimmed, `owner:${messageKey}`));
    return { redeemed: true };
  }

  if (trimmed.startsWith("/")) return handleCommand(business, member, chatId, trimmed);

  const hiring = await db.goal.findFirst({ where: { businessId: business.id, status: "HIRING" }, orderBy: { createdAt: "desc" } });
  if (hiring) {
    await continueHiring(business, hiring, chatId, trimmed);
    return { hiring: hiring.id };
  }

  const { output, goal } = await classify(business, trimmed);
  switch (output.intent) {
    case "NEW_GOAL": {
      if (goal && goal.status !== "REVIEW") {
        await sendMessage(
          chatId,
          `${output.reply}\n\nI'm working on one goal at a time, and the current one runs until ${goal.deadline ? shortDate(goal.deadline) : "its deadline"}: ${goal.measureText ?? goal.jobText}. Send /goal to see how it's going.`,
        );
        return { intent: "NEW_GOAL", blocked: goal.id };
      }
      if (goal?.status === "REVIEW") await db.goal.update({ where: { id: goal.id }, data: { status: "DONE" } });
      const g = await startGoal(business, member, chatId, trimmed);
      return { intent: "NEW_GOAL", goalId: g.id };
    }
    case "NOTE":
    case "RULE": {
      const menu = await db.menuItem.findMany({ where: { businessId: business.id } });
      const match = (name: string) => menu.find((m) => m.name.toLowerCase() === name.toLowerCase() || m.nameAm === name || m.name.toLowerCase().includes(name.toLowerCase()) || name.toLowerCase().includes(m.name.toLowerCase()));
      const { onMenuChanged } = await import("@/lib/runtime/menu-changes");
      for (const [names, available] of [[output.soldOutItems, false], [output.backInStockItems, true]] as const) {
        for (const name of names) {
          const item = match(name);
          if (!item || item.available === available) continue;
          await db.menuItem.update({ where: { id: item.id }, data: { available } });
          await onMenuChanged(business.id, item.id);
        }
      }
      const note = await db.note.create({
        data: { businessId: business.id, kind: output.intent, text: (output.noteText ?? trimmed).slice(0, 1000), handledAt: output.changesPlan ? null : new Date() },
      });
      await sendMessage(chatId, output.reply || t(business.language, "ownerNoted", { note: note.text }));
      if (output.intent === "NOTE" && output.changesPlan && goal?.status === "ACTIVE") {
        await enqueue({ type: "manager.replan", key: `replan:note:${note.id}`, businessId: business.id, payload: { businessId: business.id, goalId: goal.id, trigger: "OWNER_NOTE", noteId: note.id } });
      }
      return { intent: output.intent, noteId: note.id };
    }
    case "GOAL_CHANGE": {
      if (!goal || !output.goalChange) {
        await sendMessage(chatId, output.reply);
        return { intent: "GOAL_CHANGE", applied: false };
      }
      const { proposeGoalChange } = await import("@/lib/agents/manager/goal-change");
      await proposeGoalChange(business, goal, output.goalChange, "owner");
      return { intent: "GOAL_CHANGE" };
    }
    default:
      await sendMessage(chatId, output.reply);
      return { intent: output.intent };
  }
}

async function handleCommand(business: Business, member: Member, chatId: string, text: string) {
  const cmd = text.split(/\s+/)[0].toLowerCase();
  switch (cmd) {
    case "/help":
    case "/start":
      await sendMessage(chatId, t(business.language, "help"));
      return { command: cmd };
    case "/goal": {
      const goal = await db.goal.findFirst({ where: { businessId: business.id, status: { not: "ABANDONED" } }, orderBy: { createdAt: "desc" } });
      if (!goal) {
        await sendMessage(chatId, "No goal yet. Tell me what you want, in your own words.");
        return { command: cmd };
      }
      const f = (goal.lastForecast ?? null) as { progress?: number; probability?: number; status?: string } | null;
      const lines = [
        `Goal: ${goal.measureText ?? goal.jobText}`,
        `Status: ${goal.status.toLowerCase()}`,
        f ? `So far: ${f.progress ?? 0} of ${goal.target} · ${Math.round((f.probability ?? 0) * 100)}% likely (${(f.status ?? "").replace("_", " ")})` : null,
        goal.budgetCents ? `Budget: ${birr(goal.budgetCents)}` : null,
      ].filter(Boolean);
      await sendMessage(chatId, lines.join("\n"));
      return { command: cmd };
    }
    case "/plan": {
      const { planSummaryText } = await import("@/lib/runtime/plan-text");
      await sendMessage(chatId, await planSummaryText(business.id));
      return { command: cmd };
    }
    case "/brief": {
      const { buildBrief } = await import("@/lib/agents/brief");
      const brief = await buildBrief(business);
      await sendMessage(chatId, brief.text);
      return { command: cmd };
    }
    case "/approvals": {
      const pending = await db.approval.findMany({ where: { businessId: business.id, status: "PENDING" }, orderBy: { createdAt: "asc" } });
      if (pending.length === 0) await sendMessage(chatId, "Nothing is waiting for you.");
      for (const a of pending) {
        const { sendApprovalRequest } = await import("@/lib/runtime/approvals");
        await sendApprovalRequest(a.id, true);
      }
      return { command: cmd, pending: pending.length };
    }
    case "/level":
      await sendMessage(
        chatId,
        `I'm at level ${business.autonomyLevel} (${["", "Assist: I ask before every post", "Trusted: I post on time if you haven't answered", "Autopilot: I do routine and notable work and report it"][business.autonomyLevel]}). ${business.approvedStreak} posts in a row approved without edits. Important actions always wait for you. Change it in Setup.`,
      );
      return { command: cmd };
    case "/today": {
      // "/today 45" or "/today 45 8200": today's customers (and sales in birr), for the baseline and holdout lift.
      const [, customers, sales] = text.split(/\s+/);
      const n = Number(customers);
      if (!Number.isInteger(n) || n < 0 || n > 100000) {
        await sendMessage(chatId, "Send today's numbers like this: /today 45 (customers), or /today 45 8200 (customers and sales in birr).");
        return { command: cmd };
      }
      const { addisDayKey, businessNow, dbDate } = await import("@/lib/time");
      const day = dbDate(addisDayKey(businessNow(business)));
      const salesCents = sales && Number(sales) >= 0 ? toCents(Number(sales)) : null;
      await db.dailyStat.upsert({ where: { businessId_date: { businessId: business.id, date: day } }, create: { businessId: business.id, date: day, customers: n, salesCents }, update: { customers: n, salesCents } });
      await sendMessage(chatId, `Saved: ${n} customers today${salesCents !== null ? `, ${birr(salesCents)} in sales` : ""}. Thanks! This is how I measure real lift, not just codes.`);
      return { command: cmd };
    }
    case "/pause":
      await db.business.update({ where: { id: business.id }, data: { paused: true } });
      await sendMessage(chatId, "Paused. I won't publish anything or message customers until you send /resume. I'll keep answering customer questions.");
      return { command: cmd };
    case "/resume":
      await db.business.update({ where: { id: business.id }, data: { paused: false } });
      await sendMessage(chatId, "Resumed. Scheduled work continues.");
      return { command: cmd };
    default:
      await sendMessage(chatId, t(business.language, "help"));
      void member;
      void measureText;
      return { command: "unknown" };
  }
}
