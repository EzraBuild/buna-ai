import { db } from "@/lib/db";
import type { Business } from "@/generated/prisma/client";
import { Prisma } from "@/generated/prisma/client";
import { capability, type Actor } from "@/lib/runtime/capabilities";
import { stableHash } from "@/lib/crypto";
import { businessNow, addDays } from "@/lib/time";

/** Action logs are stamped in business time so the brief and the Agents screen line up with the demo clock. */

/**
 * The policy gate (DESIGN.md "Policy gate"): every action that changes something outside
 * Buna goes through gate(). It checks the risk tier (from code), the budget, cost floors,
 * consent and the autonomy level, then runs the action, queues it for the owner's approval,
 * or refuses it. The model decides what to try; this function decides what happens.
 */

export type GateDecision = "EXECUTED" | "QUEUED_FOR_APPROVAL" | "REFUSED";
export type GateResult = { decision: GateDecision; reason: string; result?: unknown; approvalId?: string; duplicate?: boolean };

export type ExecContext = { business: Business; actor: Actor; approvalId: string | null };

export type ApprovalText = { title: string; summary: string; why?: string | null; costCents?: number | null; expiresAt?: Date };

export type CapabilityImpl = {
  /** Code checks; any error refuses the action. */
  check?: (ctx: ExecContext, input: Record<string, unknown>) => Promise<string[]>;
  /** Extra approval rules beyond the tier (never fewer). */
  alsoNeedsApproval?: (ctx: ExecContext, input: Record<string, unknown>) => Promise<boolean>;
  /** The text the owner sees in the approval request. */
  describe?: (ctx: ExecContext, input: Record<string, unknown>) => Promise<ApprovalText>;
  execute: (ctx: ExecContext, input: Record<string, unknown>) => Promise<unknown>;
};

const IMPLS: Record<string, CapabilityImpl> = {};

export function registerCapability(name: string, impl: CapabilityImpl): void {
  if (!capability(name)) throw new Error(`Unknown capability ${name}`);
  IMPLS[name] = impl;
}

let loaded = false;
async function ensureLoaded() {
  if (loaded) return;
  await import("@/lib/runtime/executors");
  loaded = true;
}

export type GateInput = {
  business: Business;
  capability: string;
  actor: Actor;
  input: Record<string, unknown>;
  idempotencyKey: string;
  goalId?: string | null;
  planTaskId?: string | null;
  /** Set when running an action the owner approved. */
  approvalId?: string | null;
  /** Customer-derived requests can never trigger an important action by themselves. */
  origin?: "plan" | "customer" | "owner" | "runtime";
};

async function log(b: Business, capName: string, tier: "ROUTINE" | "NOTABLE" | "IMPORTANT", decision: string, reason: string, g: GateInput, extra: { output?: unknown; approvalId?: string | null } = {}) {
  await db.actionLog.create({
    data: {
      businessId: b.id,
      capability: capName,
      tier,
      decision,
      reason: reason.slice(0, 1000),
      actor: g.actor,
      input: g.input as Prisma.InputJsonValue,
      output: (extra.output ?? undefined) as Prisma.InputJsonValue | undefined,
      approvalId: extra.approvalId ?? null,
      idempotencyKey: decision === "REFUSED" ? null : undefined,
      createdAt: businessNow(b),
    },
  });
}

export async function gate(g: GateInput): Promise<GateResult> {
  await ensureLoaded();
  const b = await db.business.findUniqueOrThrow({ where: { id: g.business.id } }); // fresh: level, paused
  const cap = capability(g.capability);
  if (!cap) {
    await db.actionLog.create({ data: { businessId: b.id, capability: g.capability, tier: "IMPORTANT", decision: "REFUSED", reason: "Unknown capability", actor: g.actor, input: g.input as Prisma.InputJsonValue } });
    return { decision: "REFUSED", reason: `Unknown capability ${g.capability}` };
  }
  const tier = cap.tier;
  const refuse = async (reason: string): Promise<GateResult> => {
    await log(b, cap.name, tier, "REFUSED", reason, g);
    return { decision: "REFUSED", reason };
  };

  if (!cap.actors.includes(g.actor)) return refuse(`${g.actor} may not use ${cap.name}.`);
  if (g.origin === "customer" && tier === "IMPORTANT") return refuse("A customer's message can't trigger an important action.");
  if (b.paused && cap.blockedWhenPaused) return refuse("Buna is paused by the owner.");
  const impl = IMPLS[cap.name];
  if (!impl) return refuse(`${cap.name} has no implementation.`);
  const ctx: ExecContext = { business: b, actor: g.actor, approvalId: g.approvalId ?? null };

  // Same action already done (a retried job or a repeated tick): return what happened.
  const prior = await db.actionLog.findUnique({ where: { idempotencyKey: g.idempotencyKey } });
  if (prior?.decision === "EXECUTED") return { decision: "EXECUTED", reason: "Already done", result: prior.output, approvalId: prior.approvalId ?? undefined };
  if (prior?.decision === "EXECUTING") return { decision: "REFUSED", reason: "Already running", duplicate: true };
  if (prior?.decision === "QUEUED_FOR_APPROVAL" && !g.approvalId) return { decision: "QUEUED_FOR_APPROVAL", reason: "Waiting for the owner", approvalId: prior.approvalId ?? undefined };

  const errors = impl.check ? await impl.check(ctx, g.input) : [];
  if (errors.length) return refuse(errors.join(" "));

  const needsApproval = tier === "IMPORTANT" || (tier === "NOTABLE" && b.autonomyLevel === 1) || (impl.alsoNeedsApproval ? await impl.alsoNeedsApproval(ctx, g.input) : false);

  if (needsApproval) {
    if (!g.approvalId) {
      const text = impl.describe ? await impl.describe(ctx, g.input) : { title: cap.description, summary: cap.description };
      const now = businessNow(b);
      const approval = await db.approval.create({
        data: {
          businessId: b.id,
          goalId: g.goalId ?? null,
          capability: cap.name,
          tier,
          title: text.title,
          summary: text.summary,
          why: text.why ?? null,
          payload: g.input as Prisma.InputJsonValue,
          costCents: text.costCents ?? null,
          expiresAt: text.expiresAt ?? addDays(now, 1),
          actionKey: g.idempotencyKey,
          planTaskId: g.planTaskId ?? null,
          createdAt: now,
        },
      });
      await db.actionLog.upsert({
        where: { idempotencyKey: g.idempotencyKey },
        create: { businessId: b.id, capability: cap.name, tier, decision: "QUEUED_FOR_APPROVAL", reason: "Needs the owner's OK", actor: g.actor, input: g.input as Prisma.InputJsonValue, approvalId: approval.id, idempotencyKey: g.idempotencyKey, createdAt: now },
        update: { decision: "QUEUED_FOR_APPROVAL", approvalId: approval.id },
      });
      const { sendApprovalRequest } = await import("@/lib/runtime/approvals");
      await sendApprovalRequest(approval.id);
      return { decision: "QUEUED_FOR_APPROVAL", reason: "Needs the owner's OK", approvalId: approval.id };
    }
    // Executing an approved action: it must be exactly what the owner approved.
    const approval = await db.approval.findUnique({ where: { id: g.approvalId } });
    if (!approval || approval.businessId !== b.id) return refuse("Approval not found for this business.");
    if (approval.status !== "APPROVED") return refuse(`The owner hasn't approved this (status: ${approval.status.toLowerCase()}).`);
    if (!approval.decidedAt || approval.decidedAt > approval.expiresAt) return refuse("The approval came after its deadline.");
    if (approval.planTaskId) {
      // An approval belongs to one plan version. If that plan was replaced, it can never run.
      const task = await db.planTask.findUnique({ where: { id: approval.planTaskId }, include: { plan: { select: { status: true, version: true } } } });
      if (task && task.plan.status !== "ACTIVE") {
        await db.approval.updateMany({ where: { id: approval.id, executedAt: null }, data: { status: "SUPERSEDED" } });
        return refuse(`The plan this was approved for (v${task.plan.version}) has been replaced.`);
      }
    }
    if (approval.capability !== cap.name) return refuse("The approval was for a different action.");
    if (stableHash(approval.payload) !== stableHash(g.input)) return refuse("The action differs from what the owner approved.");
    if (approval.executedAt) return { decision: "EXECUTED", reason: "Already done", result: approval.executionResult, approvalId: approval.id };
  }

  // Claim the action so it runs once, even if two workers get here together. An approved action is
  // claimed under the plan lock (shared), after checking again that its approval stands and its plan
  // is still the running one: a plan activation can't supersede it halfway (see lockPlansShared).
  const claim = await db.$transaction(
    async (tx): Promise<{ ok: true } | { ok: false; reason: string; duplicate?: boolean }> => {
      if (g.approvalId) {
        const { lockPlansShared } = await import("@/lib/runtime/plans");
        await lockPlansShared(tx, b.id);
        const ap = await tx.approval.findUnique({ where: { id: g.approvalId } });
        if (!ap || ap.status !== "APPROVED") return { ok: false, reason: `The owner hasn't approved this (status: ${(ap?.status ?? "missing").toLowerCase()}).` };
        if (ap.planTaskId) {
          const task = await tx.planTask.findUnique({ where: { id: ap.planTaskId }, include: { plan: { select: { status: true, version: true } } } });
          if (task && task.plan.status !== "ACTIVE") {
            await tx.approval.updateMany({ where: { id: ap.id, executedAt: null }, data: { status: "SUPERSEDED" } });
            return { ok: false, reason: `The plan this was approved for (v${task.plan.version}) has been replaced.` };
          }
        }
      }
      const claimed = await tx.actionLog.updateMany({
        where: { idempotencyKey: g.idempotencyKey, decision: { in: ["QUEUED_FOR_APPROVAL", "FAILED"] } },
        data: { decision: "EXECUTING", approvalId: g.approvalId ?? undefined },
      });
      if (claimed.count === 0) {
        const created = await tx.actionLog.createMany({
          data: [{ businessId: b.id, capability: cap.name, tier, decision: "EXECUTING", reason: "Running", actor: g.actor, input: g.input as Prisma.InputJsonValue, idempotencyKey: g.idempotencyKey, approvalId: g.approvalId ?? null, createdAt: businessNow(b) }],
          skipDuplicates: true,
        });
        if (created.count === 0) return { ok: false, reason: "Already running or done", duplicate: true };
      }
      return { ok: true };
    },
    { maxWait: 20_000, timeout: 30_000 },
  );
  if (!claim.ok) return claim.duplicate ? { decision: "REFUSED", reason: claim.reason, duplicate: true } : refuse(claim.reason);

  try {
    const result = await impl.execute(ctx, g.input);
    await db.actionLog.update({
      where: { idempotencyKey: g.idempotencyKey },
      data: { decision: "EXECUTED", reason: needsApproval ? "Approved by the owner" : `${tier.toLowerCase()} action`, output: (result ?? null) as Prisma.InputJsonValue, approvalId: g.approvalId ?? null },
    });
    if (g.approvalId) {
      await db.approval.update({ where: { id: g.approvalId }, data: { executedAt: new Date(), executionResult: (result ?? null) as Prisma.InputJsonValue } });
    }
    return { decision: "EXECUTED", reason: "Done", result, approvalId: g.approvalId ?? undefined };
  } catch (e) {
    await db.actionLog.update({
      where: { idempotencyKey: g.idempotencyKey },
      data: { decision: "FAILED", reason: e instanceof Error ? e.message.slice(0, 1000) : String(e) },
    });
    throw e;
  }
}
