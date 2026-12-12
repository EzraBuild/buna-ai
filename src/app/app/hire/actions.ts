"use server";

import { idSchema } from "@/lib/validate";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";
import { requireOwner } from "@/lib/access";
import { tenantDb } from "@/lib/tenant";
import { db } from "@/lib/db";
import { agreeMeasure, continueHiring, resolveTarget, rewindHiring, startGoal, type HiringOut } from "@/lib/agents/manager/hiring";
import { decideApproval } from "@/lib/runtime/approvals";
import { enqueue } from "@/lib/jobs/queue";
import { runJobNow, drain } from "@/lib/jobs/runner";
import { MissingConfigError } from "@/lib/env";
import { DeferError } from "@/lib/jobs/queue";

/**
 * The web hiring flow. Same logic as the Telegram hiring chat (src/lib/agents/manager/hiring.ts);
 * the web just reads the transcript instead of receiving messages.
 */
export type HireResult = { ok: true } | { ok: false; error: string };

const web: HiringOut = async () => {};
const text = z.string().trim().min(2, "Write a few words first.").max(1000);

function fail(e: unknown): HireResult {
  if (e instanceof z.ZodError) return { ok: false, error: e.issues[0]?.message ?? "Check your answer." };
  if (e instanceof MissingConfigError) return { ok: false, error: `${e.message} (or set BUNA_AI_MODE=scripted for offline mode).` };
  if (e instanceof DeferError) return { ok: false, error: "Gemini is busy or the free limit is reached. Try again in a minute." };
  return { ok: false, error: e instanceof Error ? e.message : String(e) };
}

async function hiringGoal(businessId: string) {
  return tenantDb(businessId).goal.findFirst({ where: { businessId, status: { in: ["HIRING", "PLANNING"] } }, orderBy: { createdAt: "desc" } });
}

export async function hireStart(job: string): Promise<HireResult> {
  try {
    const { business, member, tdb } = await requireOwner();
    const running = await tdb.goal.findFirst({ where: { businessId: business.id, status: { in: ["HIRING", "PLANNING", "ACTIVE"] } } });
    if (running) return { ok: false, error: "Buna is already working on a goal. Finish or review it first." };
    if ((await tdb.menuItem.count({ where: { businessId: business.id } })) === 0) return { ok: false, error: "Add your menu in Setup first, so Buna knows what you sell." };
    await startGoal(business, member, web, text.parse(job));
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function hireAnswer(answer: string): Promise<HireResult> {
  try {
    const { business } = await requireOwner();
    const goal = await hiringGoal(business.id);
    if (!goal || goal.status !== "HIRING") return { ok: false, error: "There's no hiring chat in progress." };
    await continueHiring(business, goal, web, text.parse(answer));
    await maybeWritePlan(business.id);
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function hireAgree(): Promise<HireResult> {
  try {
    const { business } = await requireOwner();
    const goal = await hiringGoal(business.id);
    if (!goal || goal.hiringStep !== "MEASURE") return { ok: false, error: "There's no measure to agree right now." };
    await agreeMeasure(business, goal, web);
    revalidatePath("/app/hire");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function hireChoose(choice: "range" | "keep"): Promise<HireResult> {
  if (!z.enum(["range", "keep"]).safeParse(choice).success) return { ok: false, error: "Invalid choice." };
  try {
    const { business } = await requireOwner();
    const goal = await hiringGoal(business.id);
    if (!goal || goal.status !== "HIRING") return { ok: false, error: "Nothing to choose right now." };
    await resolveTarget(business, goal, web, choice);
    await maybeWritePlan(business.id);
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function hireBack(to: "WHY" | "MEASURE" | "BASELINE"): Promise<HireResult> {
  if (!z.enum(["WHY", "MEASURE", "BASELINE"]).safeParse(to).success) return { ok: false, error: "Invalid step." };
  try {
    const { business } = await requireOwner();
    const goal = await hiringGoal(business.id);
    if (!goal) return { ok: false, error: "There's no hiring chat in progress." };
    await rewindHiring(business, goal, to, web);
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Edit the job itself: this brief is set aside (any plan waiting for approval is rejected) and the chat starts again. */
export async function hireRestart(): Promise<HireResult> {
  try {
    const { business, tdb } = await requireOwner();
    const goal = await hiringGoal(business.id);
    if (!goal) return { ok: false, error: "There's no hiring chat in progress." };
    const pending = await tdb.plan.findMany({ where: { goalId: goal.id, status: "PENDING_APPROVAL" } });
    for (const p of pending) {
      await tdb.plan.update({ where: { id: p.id }, data: { status: "REJECTED" } });
      await tdb.approval.updateMany({ where: { businessId: business.id, status: "PENDING", payload: { path: ["planId"], equals: p.id } }, data: { status: "REJECTED", changeNote: "The owner started the brief again" } });
    }
    await tdb.goal.update({ where: { id: goal.id }, data: { status: "ABANDONED" } });
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Once the brief is agreed, write the plan right away: queued now and written just after the
 * response, so the owner's answer comes back at once and the page shows "writing the plan" until
 * it's ready (the page polls while a plan job is running).
 */
async function maybeWritePlan(businessId: string) {
  const tdb = tenantDb(businessId);
  const goal = await tdb.goal.findFirst({ where: { businessId, status: "PLANNING" }, orderBy: { createdAt: "desc" } });
  if (!goal) return;
  const pending = await tdb.plan.findFirst({ where: { goalId: goal.id, status: "PENDING_APPROVAL" } });
  if (pending) return;
  const { job } = await enqueue({ type: "manager.plan", key: `plan:${goal.id}:first`, businessId, payload: { businessId, goalId: goal.id, trigger: "FIRST" } });
  if (job.status === "DONE") {
    // An earlier plan was withdrawn (the owner went back): write a new one.
    const again = await enqueue({ type: "manager.plan", key: `plan:${goal.id}:${Date.now()}`, businessId, payload: { businessId, goalId: goal.id, trigger: "FIRST" } });
    after(() => runJobNow(again.job.id, "hire"));
  } else after(() => runJobNow(job.id, "hire"));
}

export async function hireWritePlan(): Promise<HireResult> {
  try {
    const { business } = await requireOwner();
    await maybeWritePlan(business.id);
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function hireApprovePlan(approvalId: string): Promise<HireResult> {
  if (!idSchema.safeParse(approvalId).success) return { ok: false, error: "Invalid approval." };
  try {
    const { business, user, tdb } = await requireOwner();
    const a = await tdb.approval.findUnique({ where: { id: approvalId } });
    if (!a || a.businessId !== business.id) return { ok: false, error: "That plan isn't waiting any more." };
    const r = await decideApproval(approvalId, "approve", { userId: user.id });
    if (!r.ok) return { ok: false, error: r.message };
    // Activate the plan now (one quick job), and let the first tasks start just after the response.
    const exec = await db.job.findUnique({ where: { idempotencyKey: `approval-exec:${approvalId}` } });
    if (exec) await runJobNow(exec.id, "hire", { followUps: false });
    after(() => drain({ maxMs: 50_000, workerId: "hire" }).then(() => undefined));
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function hireChangePlan(approvalId: string, note: string): Promise<HireResult> {
  if (!idSchema.safeParse(approvalId).success) return { ok: false, error: "Invalid approval." };
  try {
    const { business, user, tdb } = await requireOwner();
    const a = await tdb.approval.findUnique({ where: { id: approvalId } });
    if (!a || a.businessId !== business.id || !a.goalId) return { ok: false, error: "That plan isn't waiting any more." };
    const body = text.parse(note);
    const r = await decideApproval(approvalId, "change", { userId: user.id }, body);
    if (!r.ok) return { ok: false, error: r.message };
    await tdb.note.create({ data: { businessId: business.id, kind: "NOTE", text: `Owner's change to the plan: ${body}` } });
    const plan = await tdb.plan.findFirst({ where: { goalId: a.goalId, status: "PENDING_APPROVAL" } });
    if (plan) await tdb.plan.update({ where: { id: plan.id }, data: { status: "REJECTED" } });
    const { job } = await enqueue({ type: "manager.plan", key: `plan:${a.goalId}:change:${Date.now()}`, businessId: business.id, payload: { businessId: business.id, goalId: a.goalId, trigger: "FIRST" } });
    after(() => runJobNow(job.id, "hire"));
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
