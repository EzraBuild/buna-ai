import { db } from "@/lib/db";
import type { Plan } from "@/lib/runtime/plan-schema";
import { evaluateOffer, windowLabel } from "@/lib/attribution/offers";
import { parseDue } from "@/lib/runtime/validator";
import { dayKeyToDate, shortDate } from "@/lib/time";
import { birr } from "@/lib/money";

/** Plain-words summaries of a plan, for the owner's approval request and /plan. */

export async function offerLines(businessId: string, plan: Plan): Promise<string[]> {
  const menu = await db.menuItem.findMany({ where: { businessId } });
  return plan.campaigns
    .filter((c) => c.offer)
    .map((c) => {
      const ev = evaluateOffer(c.offer!, menu);
      return `${ev.ok ? ev.offerText : c.name}, ${windowLabel(c.window)}, ${shortDate(dayKeyToDate(c.startDate))}–${shortDate(dayKeyToDate(c.endDate))} (up to ${birr(Math.round(c.budgetBirr * 100))})`;
    });
}

export function postMix(plan: Plan): string {
  const mix: Record<string, number> = {};
  let posts = 0;
  for (const t of plan.tasks) {
    if (t.capability !== "draft_post") continue;
    posts++;
    for (const p of t.inputs.platforms ?? []) mix[p] = (mix[p] ?? 0) + 1;
  }
  const parts = Object.entries(mix).map(([p, n]) => `${p.charAt(0) + p.slice(1).toLowerCase()} ${n}`);
  return `${posts} posts${parts.length ? ` (${parts.join(", ")})` : ""}`;
}

export async function planApprovalSummary(planId: string): Promise<{ title: string; summary: string; why: string; costCents: number }> {
  const row = await db.plan.findUniqueOrThrow({ where: { id: planId }, include: { goal: true } });
  const plan = row.data as unknown as Plan;
  const offers = await offerLines(row.businessId, plan);
  const cps = plan.checkpoints
    .slice(0, 4)
    .map((c) => `${shortDate(dayKeyToDate(c.date))}: ${c.expectedRedemptions}`)
    .join(", ");
  const filming = plan.tasks.filter((t) => t.capability === "filming_brief").length;
  const lines = [
    `${row.version === 1 ? "" : `(v${row.version}) `}${row.goal.measureText ?? row.goal.jobText}`,
    `Idea: ${plan.hypothesis}`,
    `Workstreams: ${plan.workstreams.join("; ")}`,
    `Next two weeks: ${postMix(plan)}${filming ? `, ${filming} TikTok filming brief${filming === 1 ? "" : "s"}` : ""}`,
    offers.length ? `Offers (each needs your OK separately):\n${offers.map((o) => `  • ${o}`).join("\n")}` : "No offers yet.",
    cps ? `Checkpoints (redeemed codes expected): ${cps}` : "",
    row.version > 1 && row.diff ? `Changes: ${(row.diff as string[]).slice(0, 4).join("; ")}` : "",
  ].filter(Boolean);
  const costCents = plan.campaigns.reduce((s, c) => s + (c.offer ? Math.round(c.budgetBirr * 100) : 0), 0);
  return { title: row.version === 1 ? "The plan" : "A plan change", summary: `\n${lines.join("\n")}`, why: row.reason ?? "", costCents };
}

export async function planSummaryText(businessId: string): Promise<string> {
  const row = await db.plan.findFirst({ where: { businessId, status: { in: ["ACTIVE", "PENDING_APPROVAL"] } }, orderBy: [{ createdAt: "desc" }], include: { goal: true } });
  if (!row) return "No plan yet. Tell me what you want, and I'll write one.";
  const plan = row.data as unknown as Plan;
  const tasks = await db.planTask.findMany({ where: { planId: row.id }, orderBy: { due: "asc" } });
  const next = tasks.filter((t) => ["PENDING", "QUEUED", "WAITING_APPROVAL"].includes(t.status)).slice(0, 5);
  const done = tasks.filter((t) => t.status === "DONE").length;
  return [
    `Plan v${row.version} (${row.status === "ACTIVE" ? "running" : "waiting for your OK"})`,
    `Idea: ${plan.hypothesis}`,
    `Workstreams: ${plan.workstreams.join("; ")}`,
    `${done} of ${tasks.length} tasks done.`,
    next.length ? `Next:\n${next.map((t) => `• ${shortDate(t.due)}: ${t.capability.replace("_", " ")}${(t.inputs as { platforms?: string[] }).platforms ? ` (${(t.inputs as { platforms?: string[] }).platforms!.join(", ").toLowerCase()})` : ""}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function firstDue(plan: Plan): Date | null {
  const dates = plan.tasks.map((t) => parseDue(t.due)).filter((d): d is Date => Boolean(d));
  return dates.length ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null;
}
