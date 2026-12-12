import { db } from "@/lib/db";
import type { Goal, Plan as PlanRow } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import type { Plan } from "@/lib/runtime/plan-schema";
import { parseDue } from "@/lib/runtime/validator";
import { businessNow, dayKeyToDate, shortDate } from "@/lib/time";

/** Plans are versioned; each version records why it changed and what changed. */

export async function savePlanVersion(input: {
  goal: Goal;
  plan: Plan;
  status: "PENDING_APPROVAL" | "INVALID";
  trigger: string;
  reason: string;
  diff?: string[];
  validationErrors?: string[];
  attempt: number;
  agentRunId: string | null;
}): Promise<PlanRow> {
  const last = await db.plan.findFirst({ where: { goalId: input.goal.id }, orderBy: { version: "desc" } });
  const version = (last?.version ?? 0) + 1;
  const business = await db.business.findUniqueOrThrow({ where: { id: input.goal.businessId } });
  const row = await db.plan.create({
    data: {
      createdAt: businessNow(business), // business time, so the once-a-day rule works with the demo clock
      businessId: input.goal.businessId,
      goalId: input.goal.id,
      version,
      status: input.status,
      hypothesis: input.plan.hypothesis,
      workstreams: input.plan.workstreams,
      data: input.plan as unknown as Prisma.InputJsonValue,
      reason: input.reason,
      trigger: input.trigger,
      diff: (input.diff ?? undefined) as Prisma.InputJsonValue | undefined,
      validationErrors: (input.validationErrors ?? undefined) as Prisma.InputJsonValue | undefined,
      attempt: input.attempt,
      agentRunId: input.agentRunId,
    },
  });
  if (input.status === "INVALID") return row;
  for (const t of input.plan.tasks) {
    await db.planTask.create({
      data: {
        businessId: input.goal.businessId,
        planId: row.id,
        goalId: input.goal.id,
        key: t.id,
        agent: t.agent,
        capability: t.capability,
        workstream: t.workstream,
        inputs: t.inputs as unknown as Prisma.InputJsonValue,
        dependsOn: t.dependsOn,
        due: parseDue(t.due)!,
        check: t.check,
      },
    });
  }
  for (const c of input.plan.checkpoints) {
    await db.checkpoint.create({
      data: { businessId: input.goal.businessId, goalId: input.goal.id, planId: row.id, date: new Date(dayKeyToDate(c.date).getTime() + 20 * 3_600_000), expectedRedemptions: c.expectedRedemptions },
    });
  }
  return row;
}

/**
 * Make a plan version the running one. The previous version is superseded and its tasks that
 * haven't started are cancelled; tasks already done or running are kept as history.
 */
export async function activatePlan(planId: string) {
  const plan = await db.plan.findUniqueOrThrow({ where: { id: planId } });
  return db.$transaction(async (tx) => {
    const previous = await tx.plan.findMany({ where: { goalId: plan.goalId, status: "ACTIVE", NOT: { id: plan.id } } });
    for (const p of previous) {
      await tx.plan.update({ where: { id: p.id }, data: { status: "SUPERSEDED" } });
      await tx.planTask.updateMany({ where: { planId: p.id, status: { in: ["PENDING"] } }, data: { status: "CANCELLED", error: `Replaced by plan v${plan.version}` } });
    }
    await tx.plan.update({ where: { id: plan.id }, data: { status: "ACTIVE", approvedAt: new Date() } });
    await tx.goal.update({ where: { id: plan.goalId }, data: { status: "ACTIVE" } });
    return { planId: plan.id, version: plan.version, superseded: previous.map((p) => p.version) };
  });
}

/** What changed between two plans, in plain words. */
export function diffPlans(before: Plan | null, after: Plan): string[] {
  if (!before) return ["First plan"];
  const out: string[] = [];
  const describe = (t: Plan["tasks"][number]) => {
    const due = parseDue(t.due);
    const when = due ? shortDate(due) : t.due;
    if (t.capability === "draft_post") return `${(t.inputs.postType ?? "post").toLowerCase().replace("_", " ")} post on ${(t.inputs.platforms ?? []).map((p) => p.toLowerCase()).join(" + ")} ${when}`;
    return `${t.capability.replace("_", " ")} ${when}`;
  };
  const key = (t: Plan["tasks"][number]) => `${t.capability}|${t.due}|${(t.inputs.platforms ?? []).join(",")}|${t.inputs.postType}`;
  const beforeKeys = new Map(before.tasks.map((t) => [key(t), t]));
  const afterKeys = new Map(after.tasks.map((t) => [key(t), t]));
  const added = after.tasks.filter((t) => !beforeKeys.has(key(t)));
  const removed = before.tasks.filter((t) => !afterKeys.has(key(t)));
  for (const t of added.slice(0, 6)) out.push(`Added: ${describe(t)}`);
  for (const t of removed.slice(0, 6)) out.push(`Dropped: ${describe(t)}`);
  if (added.length > 6) out.push(`…and ${added.length - 6} more added`);
  if (removed.length > 6) out.push(`…and ${removed.length - 6} more dropped`);
  const camps = (p: Plan) => new Map(p.campaigns.map((c) => [c.key, JSON.stringify([c.offer, c.window, c.budgetBirr])]));
  const cb = camps(before);
  for (const c of after.campaigns) {
    if (!cb.has(c.key)) out.push(`New campaign: ${c.name}`);
    else if (cb.get(c.key) !== JSON.stringify([c.offer, c.window, c.budgetBirr])) out.push(`Changed campaign: ${c.name}`);
  }
  // Platform mix of posts.
  const mix = (p: Plan) => {
    const m: Record<string, number> = {};
    for (const t of p.tasks) if (t.capability === "draft_post") for (const pl of t.inputs.platforms ?? []) m[pl] = (m[pl] ?? 0) + 1;
    return m;
  };
  const mb = mix(before);
  const ma = mix(after);
  for (const p of new Set([...Object.keys(mb), ...Object.keys(ma)])) {
    if ((mb[p] ?? 0) !== (ma[p] ?? 0)) out.push(`${p.charAt(0) + p.slice(1).toLowerCase()} posts: ${mb[p] ?? 0} → ${ma[p] ?? 0}`);
  }
  return out.length ? out : ["No changes to tasks"];
}
