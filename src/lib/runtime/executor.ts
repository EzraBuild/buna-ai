import { db } from "@/lib/db";
import type { Business, PlanTask } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { enqueue, PermanentError } from "@/lib/jobs/queue";
import { businessNow, MS_HOUR, addisParts, addisDate } from "@/lib/time";
import { gate } from "@/lib/runtime/policy";
import type { Plan } from "@/lib/runtime/plan-schema";
import type { JobHandler } from "@/lib/jobs/runner";

/**
 * The durable executor (DESIGN.md "Run by a durable executor"): ready plan tasks become jobs,
 * in dependency order, each with an idempotency key, recorded against the plan version that
 * created it. A crash or a late tick never loses or repeats work.
 */

/** How long before its due time a task starts (content is made ahead of time). */
export const LEAD_MS: Record<string, number> = {
  create_offer: 30 * MS_HOUR,
  draft_post: 26 * MS_HOUR,
  filming_brief: 30 * MS_HOUR,
  create_event: 48 * MS_HOUR,
  broadcast_offer: 0,
  enable_winback: 0,
  scan_calendar: 0,
  check_weather: 0,
  watch_competitors: 0,
  weekly_report: 0,
};

export async function advancePlans(business: Business): Promise<number> {
  const now = businessNow(business);
  const plans = await db.plan.findMany({ where: { businessId: business.id, status: "ACTIVE", goal: { status: "ACTIVE" } } });
  let queued = 0;
  for (const plan of plans) {
    const tasks = await db.planTask.findMany({ where: { planId: plan.id } });
    const status = new Map(tasks.map((t) => [t.key, t.status]));
    for (const t of tasks) {
      if (t.status !== "PENDING") continue;
      const deps = t.dependsOn.map((d) => status.get(d));
      if (deps.some((s) => s === "CANCELLED" || s === "FAILED")) {
        await db.planTask.update({ where: { id: t.id }, data: { status: "CANCELLED", error: "A task it depends on didn't happen", finishedAt: now } });
        continue;
      }
      if (!deps.every((s) => s === "DONE")) continue;
      if (t.due.getTime() - (LEAD_MS[t.capability] ?? 0) > now.getTime()) continue;
      if (t.due.getTime() + 12 * MS_HOUR < now.getTime() && t.capability !== "create_offer") {
        await db.planTask.update({ where: { id: t.id }, data: { status: "CANCELLED", error: "Missed its time", finishedAt: now } });
        continue;
      }
      const claimed = await db.planTask.updateMany({ where: { id: t.id, status: "PENDING" }, data: { status: "QUEUED" } });
      if (claimed.count !== 1) continue;
      await enqueue({ type: "task.run", key: `task:${t.id}`, businessId: business.id, planTaskId: t.id, payload: { taskId: t.id } });
      queued++;
    }
  }
  return queued;
}

async function runGateTask(business: Business, task: PlanTask, capabilityName: string, input: Record<string, unknown>) {
  const res = await gate({ business, capability: capabilityName, actor: "manager", input, idempotencyKey: `task:${task.id}`, goalId: task.goalId, planTaskId: task.id, origin: "plan" });
  if (res.decision === "QUEUED_FOR_APPROVAL") {
    await db.planTask.update({ where: { id: task.id }, data: { status: "WAITING_APPROVAL" } });
    return { waiting: res.approvalId };
  }
  if (res.decision === "REFUSED") {
    await db.planTask.update({ where: { id: task.id }, data: { status: "FAILED", error: res.reason, finishedAt: businessNow(business) } });
    await db.boardItem.create({
      data: { businessId: business.id, goalId: task.goalId, fromAgent: "runtime", kind: "TASK_FAILED", title: `Policy gate refused ${task.key} (${capabilityName})`, body: res.reason, data: { taskId: task.id }, dedupeKey: `refused:${task.id}` },
    }).catch(() => {});
    return { refused: res.reason };
  }
  await db.planTask.update({ where: { id: task.id }, data: { status: "DONE", result: (res.result ?? null) as Prisma.InputJsonValue, finishedAt: businessNow(business) } });
  return res.result;
}

export const jobRunTask: JobHandler = async (payload) => {
  const task = await db.planTask.findUnique({ where: { id: String(payload.taskId) }, include: { plan: true } });
  if (!task) throw new PermanentError("Task not found");
  if (!["QUEUED", "RUNNING"].includes(task.status)) return { skipped: task.status };
  if (task.plan.status !== "ACTIVE") {
    await db.planTask.update({ where: { id: task.id }, data: { status: "CANCELLED", error: "Its plan is no longer active" } });
    return { skipped: "plan not active" };
  }
  const business = await db.business.findUniqueOrThrow({ where: { id: task.businessId } });
  await db.planTask.update({ where: { id: task.id }, data: { status: "RUNNING", startedAt: businessNow(business), attempts: { increment: 1 } } });
  const plan = task.plan.data as unknown as Plan;
  const inputs = task.inputs as Record<string, unknown>;

  switch (task.capability) {
    case "create_offer": {
      const campaign = plan.campaigns.find((c) => c.key === inputs.campaignKey);
      if (!campaign) throw new PermanentError(`Campaign ${String(inputs.campaignKey)} not in plan`);
      return runGateTask(business, task, "create_offer", { goalId: task.goalId, planId: task.planId, campaign, why: plan.hypothesis });
    }
    case "enable_winback":
      return runGateTask(business, task, "enable_winback", {});
    case "create_event": {
      const p = addisParts(task.due);
      const startsAt = addisDate(p.year, p.month, p.day, Number(inputs.hour ?? 19)).toISOString();
      return runGateTask(business, task, "create_event", { title: String(inputs.title), startsAt, capacity: Number(inputs.capacity), description: (inputs.brief as string | null) ?? null, goalId: task.goalId });
    }
    case "broadcast_offer": {
      const campaign = await db.campaign.findFirst({ where: { goalId: task.goalId, planKey: String(inputs.campaignKey), status: "ACTIVE" } });
      if (!campaign) throw new PermanentError("The campaign to broadcast isn't running");
      const { writeBroadcast } = await import("@/lib/agents/copywriter");
      const text = await writeBroadcast(business, task, campaign);
      return runGateTask(business, task, "broadcast_offer", { campaignId: campaign.id, text });
    }
    case "draft_post":
    case "filming_brief": {
      const { runCopyTask } = await import("@/lib/agents/copywriter");
      const result = await runCopyTask(business, task);
      await db.planTask.update({ where: { id: task.id }, data: { status: "DONE", result: result as Prisma.InputJsonValue, finishedAt: businessNow(business) } });
      return result;
    }
    case "scan_calendar":
    case "check_weather":
    case "watch_competitors": {
      const { runScoutTask } = await import("@/lib/agents/scout");
      const result = await runScoutTask(business, task.capability, task.goalId);
      await db.planTask.update({ where: { id: task.id }, data: { status: "DONE", result: result as Prisma.InputJsonValue, finishedAt: businessNow(business) } });
      return result;
    }
    case "weekly_report": {
      const { weeklyReport } = await import("@/lib/agents/analyst");
      const result = await weeklyReport(business, task.goalId);
      await db.planTask.update({ where: { id: task.id }, data: { status: "DONE", result: result as Prisma.InputJsonValue, finishedAt: businessNow(business) } });
      return result;
    }
    default:
      throw new PermanentError(`Unknown capability ${task.capability}`);
  }
};
