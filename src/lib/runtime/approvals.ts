import { db } from "@/lib/db";
import type { Approval, Business } from "@/generated/prisma/client";
import { notifyOwner } from "@/lib/notify";
import { editKeyboard, sendMessage } from "@/lib/telegram/api";
import { birr } from "@/lib/money";
import { businessNow, dayTimeLabel } from "@/lib/time";
import { gate } from "@/lib/runtime/policy";
import { enqueue } from "@/lib/jobs/queue";
import type { Actor } from "@/lib/runtime/capabilities";

/**
 * Important actions wait for the owner's tap (DESIGN.md "What the owner sees"):
 *   Buna needs your OK / New offer: ... / Why: ... / Cost: up to ... (... left)
 *   [Approve] [Change] [No]   If you don't answer by ..., I won't run it.
 * One reminder; an important action is never taken without a yes.
 */

export async function committedBudgetCents(goalId: string, excludePlanKey?: string | null): Promise<number> {
  const campaigns = await db.campaign.findMany({ where: { goalId, status: { in: ["ACTIVE", "PAUSED", "PENDING_APPROVAL", "ENDED"] } } });
  let total = 0;
  for (const c of campaigns) {
    // Only the running campaign being replaced is excluded; an ended one keeps what it spent.
    if (excludePlanKey && c.planKey === excludePlanKey && c.status !== "ENDED") continue;
    if (c.status === "ENDED") {
      // An ended campaign keeps only what it actually spent.
      const spent = await db.redemption.aggregate({ where: { campaignId: c.id }, _sum: { costCents: true } });
      total += spent._sum.costCents ?? 0;
    } else total += c.budgetCents;
  }
  return total;
}

export async function approvalText(a: Approval): Promise<string> {
  const business = await db.business.findUniqueOrThrow({ where: { id: a.businessId } });
  const lines = ["Buna needs your OK", `${a.title}: ${a.summary}`];
  if (a.why) lines.push(`Why: ${a.why}`);
  if (a.costCents && a.goalId) {
    const goal = await db.goal.findUnique({ where: { id: a.goalId } });
    if (goal?.budgetCents) {
      const committed = await committedBudgetCents(goal.id);
      const left = goal.budgetCents - committed - a.costCents;
      lines.push(`Cost: up to ${birr(a.costCents)} of your ${birr(goal.budgetCents)} budget (${birr(Math.max(0, left))} left)`);
    }
  } else if (a.costCents) lines.push(`Cost: up to ${birr(a.costCents)}`);
  lines.push("");
  lines.push(`If you don't answer by ${dayTimeLabel(a.expiresAt)}, I won't run it.`);
  void business;
  return lines.join("\n");
}

const keyboard = (a: Approval) => ({
  inline_keyboard: [
    [
      { text: "Approve", callback_data: `ap:${a.id}:y`, style: "success" as const },
      { text: "Change", callback_data: `ap:${a.id}:c` },
      { text: "No", callback_data: `ap:${a.id}:n`, style: "danger" as const },
    ],
  ],
});

export async function sendApprovalRequest(approvalId: string, reminder = false): Promise<void> {
  const a = await db.approval.findUniqueOrThrow({ where: { id: approvalId } });
  if (a.status !== "PENDING") return;
  const text = (reminder ? "Reminder: " : "") + (await approvalText(a));
  const sent = await notifyOwner(a.businessId, text, { keyboard: keyboard(a), kind: "approval" });
  if (sent[0]) await db.approval.update({ where: { id: a.id }, data: { telegramMessageId: `${sent[0].chatId}:${sent[0].messageId}` } });
}

export type Decision = "approve" | "reject" | "change";

/** The owner decided. Only an owner of the approval's business can decide. */
export async function decideApproval(approvalId: string, decision: Decision, by: { telegramUserId?: string; userId?: string }, note?: string): Promise<{ ok: boolean; message: string }> {
  const a = await db.approval.findUnique({ where: { id: approvalId }, include: { business: true } });
  if (!a) return { ok: false, message: "That request doesn't exist any more." };
  const owner = await db.member.findFirst({
    where: { businessId: a.businessId, role: "OWNER", active: true, OR: [by.telegramUserId ? { telegramUserId: by.telegramUserId } : { id: "-" }, by.userId ? { userId: by.userId } : { id: "-" }] },
  });
  if (!owner) return { ok: false, message: "Only the owner can decide this." };
  if (a.status !== "PENDING") return { ok: false, message: `Already ${a.status.toLowerCase().replace("_", " ")}.` };
  const now = businessNow(a.business);
  if (now > a.expiresAt) {
    await expireApproval(a, a.business);
    return { ok: false, message: "This request expired, so I didn't run it." };
  }
  const decidedBy = by.telegramUserId ?? by.userId ?? null;
  if (decision === "approve") {
    // Atomic: the status flips only from PENDING and before the deadline, and the execute job is
    // queued in the same transaction. A second tap finds nothing to flip and changes nothing.
    const approved = await db.$transaction(async (tx) => {
      const updated = await tx.approval.updateMany({ where: { id: a.id, status: "PENDING", expiresAt: { gt: now } }, data: { status: "APPROVED", decidedAt: now, decidedBy } });
      if (updated.count === 0) return false;
      await enqueue({ type: "approval.execute", key: `approval-exec:${a.id}`, businessId: a.businessId, payload: { approvalId: a.id } }, tx);
      return true;
    });
    if (!approved) return { ok: false, message: "Already decided." };
    await clearButtons(a);
    return { ok: true, message: `Approved: ${a.title}. On it.` };
  }
  if (decision === "reject") {
    await db.approval.updateMany({ where: { id: a.id, status: "PENDING" }, data: { status: "REJECTED", decidedAt: now, decidedBy } });
    await afterNotApproved(a, "REJECTED");
    await clearButtons(a);
    return { ok: true, message: `OK, I won't do it: ${a.title}.` };
  }
  await db.approval.updateMany({ where: { id: a.id, status: "PENDING" }, data: { status: "CHANGE_REQUESTED", decidedAt: now, decidedBy, changeNote: note ?? null } });
  await clearButtons(a);
  return { ok: true, message: "What would you like to change? Tell me in your own words." };
}

async function clearButtons(a: Approval) {
  if (!a.telegramMessageId) return;
  const [chatId, messageId] = a.telegramMessageId.split(":");
  await editKeyboard(chatId, messageId).catch(() => {});
}

/** Run an approved action through the gate (it re-checks everything). */
export async function executeApproval(approvalId: string): Promise<unknown> {
  const a = await db.approval.findUniqueOrThrow({ where: { id: approvalId }, include: { business: true } });
  if (a.status !== "APPROVED") return { skipped: a.status };
  const res = await gate({
    business: a.business,
    capability: a.capability,
    actor: (a.capability === "change_goal" ? "owner" : "runtime") as Actor,
    input: a.payload as Record<string, unknown>,
    idempotencyKey: a.actionKey ?? `approval:${a.id}`,
    goalId: a.goalId,
    approvalId: a.id,
  });
  if (res.duplicate) return res; // another worker is running (or ran) this very action: nothing to report
  if (res.decision === "EXECUTED") {
    if (a.planTaskId) await db.planTask.updateMany({ where: { id: a.planTaskId, status: "WAITING_APPROVAL" }, data: { status: "DONE", result: (res.result ?? null) as object, finishedAt: new Date() } });
  } else {
    // Something changed since the owner said yes (e.g. the budget was used up): tell them.
    await notifyOwner(a.businessId, `I couldn't run "${a.title}" after all: ${res.reason}`, { kind: "approval_failed" });
    if (a.planTaskId) await db.planTask.updateMany({ where: { id: a.planTaskId }, data: { status: "FAILED", error: res.reason, finishedAt: new Date() } });
  }
  return res;
}

async function afterNotApproved(a: Approval, status: "REJECTED" | "EXPIRED") {
  if (a.planTaskId) {
    const task = await db.planTask.findUnique({ where: { id: a.planTaskId } });
    if (task) {
      await db.planTask.update({ where: { id: task.id }, data: { status: "CANCELLED", error: `Owner ${status === "REJECTED" ? "said no" : "didn't answer"}`, finishedAt: new Date() } });
      await cancelDependents(task.planId, task.key);
    }
  }
  await db.boardItem.create({
    data: {
      businessId: a.businessId,
      goalId: a.goalId,
      fromAgent: "runtime",
      // A plan task the owner turned down can't run: like a failed task, it wakes the Manager.
      kind: a.planTaskId ? "TASK_FAILED" : "HANDOFF",
      title: `Owner ${status === "REJECTED" ? "rejected" : "didn't approve in time"}: ${a.title}`,
      body: `${a.summary}${a.changeNote ? ` (note: ${a.changeNote})` : ""}`,
      data: { approvalId: a.id, capability: a.capability, status },
    },
  });
}

export async function cancelDependents(planId: string, key: string): Promise<number> {
  const tasks = await db.planTask.findMany({ where: { planId, status: { in: ["PENDING", "QUEUED"] } } });
  const cancelled = new Set<string>([key]);
  let changed = true;
  let n = 0;
  while (changed) {
    changed = false;
    for (const t of tasks) {
      if (cancelled.has(t.key)) continue;
      if (t.dependsOn.some((d) => cancelled.has(d))) {
        cancelled.add(t.key);
        await db.planTask.update({ where: { id: t.id }, data: { status: "CANCELLED", error: "A task it depends on didn't happen", finishedAt: new Date() } });
        changed = true;
        n++;
      }
    }
  }
  return n;
}

async function expireApproval(a: Approval, business: Business) {
  const updated = await db.approval.updateMany({ where: { id: a.id, status: "PENDING" }, data: { status: "EXPIRED", decidedAt: businessNow(business) } });
  if (updated.count === 0) return;
  await afterNotApproved(a, "EXPIRED");
  await clearButtons(a);
  await notifyOwner(a.businessId, `You didn't answer in time, so I didn't run: ${a.title}.`, { kind: "approval_expired" });
}

/** Called by the tick: one reminder at the halfway point, then expiry. */
export async function approvalDuties(business: Business): Promise<number> {
  const now = businessNow(business);
  const pending = await db.approval.findMany({ where: { businessId: business.id, status: "PENDING" } });
  let n = 0;
  for (const a of pending) {
    if (now > a.expiresAt) {
      await expireApproval(a, business);
      n++;
    } else if (!a.reminderSentAt && now.getTime() > a.createdAt.getTime() + (a.expiresAt.getTime() - a.createdAt.getTime()) / 2) {
      const claimed = await db.approval.updateMany({ where: { id: a.id, reminderSentAt: null }, data: { reminderSentAt: now } });
      if (claimed.count === 1) {
        await sendApprovalRequest(a.id, true);
        n++;
      }
    }
  }
  return n;
}

export async function sendTo(chatId: string, text: string) {
  await sendMessage(chatId, text);
}
