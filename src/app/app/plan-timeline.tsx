import { tenantDb } from "@/lib/tenant";
import { Badge } from "@/components/base";
import { shortDate } from "@/lib/time";
import { cn } from "@/lib/utils";

export const TRIGGER_LABEL: Record<string, string> = {
  FIRST: "first plan",
  CHECKPOINT: "behind at a checkpoint",
  INSIGHT: "a specialist's insight",
  OWNER_NOTE: "your note",
  OWNER_CHANGE: "your change",
  TASK_FAILED: "a task couldn't run",
  PLATFORM_LOST: "a platform disconnected",
  HORIZON: "next two weeks planned",
};

const statusTone = (s: string) => (s === "ACTIVE" ? "good" : s === "INVALID" || s === "REJECTED" ? "bad" : s === "PENDING_APPROVAL" ? "warn" : "neutral");

/** Every plan version with what triggered it and the reason, newest first. */
export async function PlanTimeline({ businessId, goalId, limit, showDiff = false }: { businessId: string; goalId: string; limit?: number; showDiff?: boolean }) {
  const all = await tenantDb(businessId).plan.findMany({ where: { goalId }, orderBy: { version: "desc" }, select: { id: true, version: true, status: true, trigger: true, reason: true, createdAt: true, diff: true, validationErrors: true } });
  if (all.length === 0) return <p className="px-4 py-6 text-[13px] text-muted-foreground">No plan yet. The Manager writes one once the brief is agreed.</p>;
  // Routine extensions of the two-week horizon are folded into one line, so real changes stand out.
  type Row = (typeof all)[number] & { folded?: number; from?: number };
  const rows: Row[] = [];
  for (const p of all) {
    const prev = rows[rows.length - 1];
    if (p.trigger === "HORIZON" && p.status !== "ACTIVE" && prev && prev.trigger === "HORIZON" && prev.status !== "ACTIVE") {
      prev.folded = (prev.folded ?? 1) + 1;
      prev.from = p.version;
    } else rows.push({ ...p });
  }
  const plans = limit ? rows.slice(0, limit) : rows;
  return (
    <ol className="relative">
      {plans.map((p, i) => (
        <li key={p.id} className="relative grid grid-cols-[1.25rem_1fr] gap-3 px-4 py-3">
          <span className="relative flex justify-center" aria-hidden>
            {i < plans.length - 1 && <span className="absolute top-3 -bottom-6 w-px bg-line" />}
            <span className={cn("relative mt-1 size-2.5 border", p.status === "ACTIVE" ? "border-crema bg-crema" : "border-line-strong bg-background")} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-mono text-[12px]">{p.folded ? `v${p.from}–v${p.version}` : `v${p.version}`}</span>
              <Badge tone={statusTone(p.status)}>{p.status.toLowerCase().replace(/_/g, " ")}</Badge>
              <span className="font-mono text-[11px] text-dim">
                {TRIGGER_LABEL[p.trigger ?? ""] ?? (p.trigger ?? "").toLowerCase()} · {shortDate(p.createdAt)}
              </span>
            </div>
            <p className="mt-1 text-[13px] text-muted-foreground">{p.folded ? `Extended the plan for the next 14 days, ${p.folded} times. No change of strategy.` : p.reason}</p>
            {showDiff && Array.isArray(p.diff) && p.version > 1 && (p.diff as string[]).length > 0 && (
              <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-dim">
                {(p.diff as string[]).slice(0, 6).map((d, k) => (
                  <li key={k}>~ {d}</li>
                ))}
              </ul>
            )}
            {showDiff && Array.isArray(p.validationErrors) && (
              <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-bad">
                {(p.validationErrors as string[]).slice(0, 4).map((d, k) => (
                  <li key={k}>✕ {d}</li>
                ))}
              </ul>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
