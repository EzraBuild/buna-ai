import { db } from "@/lib/db";
import type { JobHandler } from "@/lib/jobs/runner";
import { PermanentError } from "@/lib/jobs/queue";
import { writePlan } from "@/lib/agents/manager/planner";
import { executeApproval } from "@/lib/runtime/approvals";
import { businessNow, MS_HOUR } from "@/lib/time";

export const jobManagerPlan: JobHandler = async (payload) => {
  const goal = await db.goal.findUnique({ where: { id: String(payload.goalId) }, include: { business: true } });
  if (!goal) throw new PermanentError("Goal not found");
  if (goal.status !== "PLANNING") return { skipped: goal.status };
  const pending = await db.plan.findFirst({ where: { goalId: goal.id, status: "PENDING_APPROVAL" } });
  if (pending) return { skipped: "a plan is already waiting for the owner", planId: pending.id };
  return writePlan(goal.business, goal, String(payload.trigger ?? "FIRST"));
};

/** Triggers that may change the plan the same day; everything else waits a day (stability). */
export const URGENT_TRIGGERS = new Set(["OWNER_NOTE", "OWNER_CHANGE", "TASK_FAILED", "PLATFORM_LOST"]);

export const jobManagerReplan: JobHandler = async (payload) => {
  const goal = await db.goal.findUnique({ where: { id: String(payload.goalId) }, include: { business: true } });
  if (!goal) throw new PermanentError("Goal not found");
  if (!["ACTIVE", "PLANNING"].includes(goal.status)) return { skipped: goal.status };
  const trigger = String(payload.trigger ?? "CHECKPOINT");
  const business = goal.business;
  const now = businessNow(business);

  // A plan waiting for the owner: an owner change replaces it; other triggers wait for the decision.
  const pending = await db.plan.findFirst({ where: { goalId: goal.id, status: "PENDING_APPROVAL" } });
  if (pending) {
    if (trigger !== "OWNER_CHANGE") return { skipped: "plan waiting for the owner" };
    await db.plan.update({ where: { id: pending.id }, data: { status: "REJECTED" } });
    await db.approval.updateMany({ where: { businessId: business.id, status: { in: ["PENDING", "CHANGE_REQUESTED"] }, payload: { path: ["planId"], equals: pending.id } }, data: { status: "REJECTED" } });
  }

  if (!URGENT_TRIGGERS.has(trigger)) {
    const recent = await db.plan.findFirst({ where: { goalId: goal.id, status: { in: ["ACTIVE", "SUPERSEDED"] }, createdAt: { gt: new Date(now.getTime() - 24 * MS_HOUR) }, version: { gt: 1 } } });
    if (recent) return { skipped: "the plan already changed in the last 24 hours" };
  }

  const reason = String(payload.reason ?? trigger);
  const outcome = await writePlan(business, goal, trigger, { reason });
  if (payload.noteId) await db.note.updateMany({ where: { id: String(payload.noteId) }, data: { handledAt: now } });
  if (payload.boardItemIds) {
    await db.boardItem.updateMany({ where: { id: { in: payload.boardItemIds as string[] } }, data: { status: "ACTED", resolution: `Plan updated (${outcome.status})`, resolvedAt: now } });
  }
  return outcome;
};

export const jobApprovalExecute: JobHandler = async (payload) => executeApproval(String(payload.approvalId));
