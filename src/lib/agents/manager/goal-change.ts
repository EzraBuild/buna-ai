import type { Business, Goal } from "@/generated/prisma/client";
import { gate } from "@/lib/runtime/policy";
import { notifyOwner } from "@/lib/notify";
import { cleanMeasure } from "@/lib/agents/manager/hiring";
import { addisDayKey } from "@/lib/time";

/**
 * A change to the goal or its budget is an important action: it always goes to the owner
 * as an approval, even when the owner asked for it in chat (they confirm the exact numbers).
 */
export async function proposeGoalChange(business: Business, goal: Goal, change: { target?: number | null; deadline?: string | null; budgetBirr?: number | null }, source: "owner" | "manager") {
  const m = cleanMeasure(business, change, goal);
  const input: Record<string, unknown> = { goalId: goal.id };
  if (change.target && m.target !== goal.target) input.target = m.target;
  if (change.deadline && goal.deadline && addisDayKey(m.deadline) !== addisDayKey(goal.deadline)) input.deadline = addisDayKey(m.deadline);
  if (change.budgetBirr && m.budgetCents !== goal.budgetCents) input.budgetCents = m.budgetCents;
  if (Object.keys(input).length === 1) {
    await notifyOwner(business.id, "I didn't catch a change I can make. Tell me the new target, deadline or budget.", { kind: "goal_change" });
    return null;
  }
  return gate({ business, capability: "change_goal", actor: source === "owner" ? "owner" : "manager", input, idempotencyKey: `goal-change:${goal.id}:${JSON.stringify(input)}:${Date.now()}`, goalId: goal.id, origin: source === "owner" ? "owner" : "plan" });
}
