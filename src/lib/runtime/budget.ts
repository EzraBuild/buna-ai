import { db, type Tx } from "@/lib/db";
import { REDEEM_GRACE_MS } from "@/lib/attribution/offers";

/**
 * The goal's discount budget (docs/ENGINEERING.md "Money"). All amounts are integer santim
 * (1 birr = 100 santim), stored in *Cents columns.
 *
 * goals.reservedCents holds what offers have taken from the budget: a running offer holds its
 * whole budget; an ended offer holds only what it spent. Reserving is one conditional UPDATE, in
 * the same transaction that creates the offer, so concurrent offers can never take the budget
 * below zero. A CHECK constraint (0 <= reservedCents <= budgetCents) is the last line of defence.
 */

export class BudgetExceededError extends Error {
  constructor(public readonly neededCents: number, public readonly leftCents: number) {
    super(`Not enough budget left: this needs ${neededCents} santim, ${leftCents} santim are free.`);
    this.name = "BudgetExceededError";
  }
}

/** Take `cents` from the goal's budget, or throw if it doesn't fit. Call inside the transaction that creates the offer. */
export async function reserveBudget(tx: Tx, goalId: string, cents: number): Promise<void> {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error(`A reservation must be a whole, non-negative number of santim (got ${cents}).`);
  const updated = await tx.$executeRaw`
    UPDATE goals SET "reservedCents" = "reservedCents" + ${cents}
    WHERE id = ${goalId} AND ("budgetCents" IS NULL OR "reservedCents" + ${cents} <= "budgetCents")`;
  if (updated !== 1) {
    const goal = await tx.goal.findUnique({ where: { id: goalId }, select: { budgetCents: true, reservedCents: true } });
    throw new BudgetExceededError(cents, Math.max(0, (goal?.budgetCents ?? 0) - (goal?.reservedCents ?? 0)));
  }
}

/**
 * Give an ended offer's unspent budget back to the goal, exactly once, and only when none of its
 * codes can still be redeemed (so what it spent is final).
 */
export async function releaseCampaign(campaignId: string, now: Date): Promise<number> {
  return db.$transaction(async (tx) => {
    const live = await tx.code.count({ where: { campaignId, status: "ISSUED", expiresAt: { gt: new Date(now.getTime() - REDEEM_GRACE_MS) } } });
    if (live > 0) return 0;
    const marked = await tx.campaign.updateMany({ where: { id: campaignId, status: "ENDED", releasedAt: null }, data: { releasedAt: now } });
    if (marked.count !== 1) return 0;
    const c = await tx.campaign.findUniqueOrThrow({ where: { id: campaignId }, select: { goalId: true, budgetCents: true } });
    const spent = (await tx.redemption.aggregate({ where: { campaignId }, _sum: { costCents: true } }))._sum.costCents ?? 0;
    const unspent = Math.max(0, c.budgetCents - spent);
    if (unspent > 0) {
      await tx.$executeRaw`UPDATE goals SET "reservedCents" = GREATEST(0, "reservedCents" - ${unspent}) WHERE id = ${c.goalId}`;
    }
    return unspent;
  });
}

/** Free budget left on a goal (the source of truth is the reserved counter). */
export async function freeBudgetCents(goalId: string): Promise<number> {
  const g = await db.goal.findUnique({ where: { id: goalId }, select: { budgetCents: true, reservedCents: true } });
  return Math.max(0, (g?.budgetCents ?? 0) - (g?.reservedCents ?? 0));
}
