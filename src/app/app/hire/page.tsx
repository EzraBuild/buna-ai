import { db } from "@/lib/db";
import { ArrowRight } from "lucide-react";
import { requireAccess } from "@/lib/access";
import { Badge, ButtonLink, Corners, Empty, PageHeader } from "@/components/base";
import { offerWindowSchema, windowLabel } from "@/lib/attribution/offers";
import { planApprovalSummary } from "@/lib/runtime/plan-text";
import { shortDate } from "@/lib/time";
import { birr } from "@/lib/money";
import { cn } from "@/lib/utils";
import { EditStep, HireChat, type Entry, type HireState } from "./hire-chat";
import { STEPS, type StepKey } from "./steps";
import type { Goal } from "@/generated/prisma/client";

/** "Hire Buna" while hiring, "The brief" once the goal is running (the same as the page's own title). */
export async function generateMetadata() {
  const { business, tdb } = await requireAccess();
  const active = await tdb.goal.findFirst({ where: { businessId: business.id, status: "ACTIVE" }, select: { id: true } });
  return { title: active ? "The brief" : "Hire Buna" };
}

type Row = { key: string; label: string; value: string | null; step: StepKey; edit?: "JOB" | "WHY" | "MEASURE" | "BASELINE" };

/**
 * The goal contract: a spec sheet that fills in as the owner answers, agreed at the measure
 * and signed when the first plan is approved.
 */
function Contract({ goal, current, ownerName, cafe, editable, planLine }: { goal: Goal | null; current: StepKey | "DONE"; ownerName: string; cafe: string; editable: boolean; planLine: string | null }) {
  const w = offerWindowSchema.safeParse(goal?.window);
  const base = (goal?.baseline ?? null) as { sources?: string[] } | null;
  const reached = (s: StepKey) => current === "DONE" || STEPS.findIndex((x) => x.key === s) < STEPS.findIndex((x) => x.key === current);
  const measured = Boolean(goal?.target) && (reached("MEASURE") || current === "MEASURE");
  const rows: Row[] = [
    { key: "job", label: "Job", value: goal?.jobText ? `“${goal.jobText}”` : null, step: "JOB", edit: "JOB" },
    { key: "why", label: "Why", value: goal?.why ?? null, step: "WHY", edit: "WHY" },
    { key: "limits", label: "Off limits", value: goal?.why ? goal.limits ?? "Nothing named" : null, step: "WHY", edit: "WHY" },
    { key: "target", label: "Target", value: measured ? `${goal!.target} extra customers` : null, step: "MEASURE", edit: "MEASURE" },
    { key: "window", label: "Counted", value: measured && w.success ? windowLabel(w.data) : null, step: "MEASURE", edit: "MEASURE" },
    { key: "deadline", label: "Deadline", value: measured && goal?.deadline ? shortDate(goal.deadline) : null, step: "MEASURE", edit: "MEASURE" },
    { key: "budget", label: "Budget", value: measured && goal?.budgetCents ? birr(goal.budgetCents) : null, step: "MEASURE", edit: "MEASURE" },
    { key: "baseline", label: "Baseline", value: goal?.baseline ? base?.sources?.join(" · ") || "Owner's estimate" : null, step: "BASELINE", edit: "BASELINE" },
    { key: "plan", label: "Plan", value: planLine, step: "PLAN" },
  ];
  const signed = goal?.status === "ACTIVE";
  const agreed = Boolean(goal?.agreedAt);
  const filled = rows.filter((r) => r.value).length;
  const shownRows = rows.filter((r) => r.value || r.step === current);
  const later = rows.filter((r) => !r.value && r.step !== current);
  return (
    <section className="relative flex h-full min-h-0 min-w-0 flex-col border border-line bg-card" aria-label="Goal contract">
      <Corners />
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-line px-5">
        <span className="text-[15px] font-semibold tracking-tight">Goal contract</span>
        <Badge tone={signed ? "good" : agreed ? "brand" : "neutral"}>{signed ? `Signed${goal?.agreedAt ? ` · ${shortDate(goal.agreedAt)}` : ""}` : agreed ? "Measure agreed" : `Draft · ${filled} of ${rows.length}`}</Badge>
      </div>
      <div className="shrink-0 px-5 py-3.5">
        <div className="text-[12px] text-muted-foreground">Buna × {cafe}</div>
        <h2 lang={goal?.measureText && /[ሀ-፿]/.test(goal.measureText) ? "am" : undefined} className="mt-0.5 text-[17px] leading-snug tracking-tight">{goal?.measureText && agreed ? goal.measureText : "Fills in as you answer"}</h2>
      </div>
      <dl className="min-h-0 flex-1 divide-y divide-line overflow-y-auto border-t border-line">
        {shownRows.map((r) => (
          <div key={r.key} className={cn("grid grid-cols-[5.75rem_1fr_auto] items-baseline gap-3 px-5 py-2 text-[13px]", !r.value && "text-muted-foreground")}>
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd lang={r.value && /[ሀ-፿]/.test(r.value) ? "am" : undefined} className="min-w-0">
              {r.value ?? <span className="text-xs">{current === r.step ? "In the chat now" : "Waiting"}</span>}
            </dd>
            <span>{editable && r.value && r.edit && <EditStep to={r.edit} label={r.label.toLowerCase()} />}</span>
          </div>
        ))}
        {later.length > 0 && (
          <div className="px-5 py-2.5 text-[12px] text-muted-foreground">
            Still to agree: {[...new Set(later.map((r) => r.label.toLowerCase()))].join(", ")}
          </div>
        )}
      </dl>
      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line px-5 py-3 text-[12px] text-muted-foreground">
        <span>
          {agreed ? (
            <>
              Agreed by <span className="font-medium text-foreground">{ownerName}</span> and <span className="font-medium text-foreground">Buna</span>
            </>
          ) : (
            "Not agreed yet"
          )}
        </span>
        <span>{agreed && goal?.agreedAt ? shortDate(goal.agreedAt) : "Buna reports daily"}</span>
      </div>
    </section>
  );
}

export default async function HirePage() {
  const { business, canEdit, user, tdb } = await requireAccess();
  const [goal, menuCount] = await Promise.all([
    tdb.goal.findFirst({ where: { businessId: business.id, status: { in: ["HIRING", "PLANNING", "ACTIVE"] } }, orderBy: { createdAt: "desc" } }),
    tdb.menuItem.count({ where: { businessId: business.id } }),
  ]);
  const ownerFirstName = user.name.split(" ")[0] || "there";

  if (menuCount === 0 && !goal) {
    return (
      <div>
        <PageHeader eyebrow="Hiring · before step 1" title="Hire Buna" subtitle="A five-minute brief, like the first conversation with a new hire." />
        <Empty title="First, your menu" action={<ButtonLink href="/app/setup#menu">Add your menu</ButtonLink>}>
          Buna needs to know what you sell and at what price before it can plan. Photograph your menu or paste it in Setup.
        </Empty>
      </div>
    );
  }

  const entries = ((goal?.hiringTranscript ?? []) as Entry[]).map((e) => ({ ...e, step: e.step ?? "JOB" }));
  let state: HireState = { kind: "start" };
  let current: StepKey | "DONE" = "JOB";
  let planLine: string | null = null;
  if (goal?.status === "HIRING") {
    current = goal.hiringStep === "DONE" ? "PLAN" : (goal.hiringStep as StepKey);
    const f = (goal.feasibility ?? null) as { feasible?: boolean } | null;
    if (goal.hiringStep === "MEASURE") {
      const w = offerWindowSchema.safeParse(goal.window);
      state = { kind: "measure", target: goal.target ?? 0, window: w.success ? windowLabel(w.data) : "-", deadline: goal.deadline ? shortDate(goal.deadline) : "-", budget: birr(goal.budgetCents ?? 0) };
    } else if (goal.hiringStep === "BASELINE" && f && f.feasible === false && goal.targetHigh) {
      state = { kind: "choose", high: goal.targetHigh, target: goal.target ?? 0 };
    } else state = { kind: "answer", step: goal.hiringStep === "BASELINE" ? "BASELINE" : "WHY" };
  } else if (goal?.status === "PLANNING") {
    current = "PLAN";
    const plan = await tdb.plan.findFirst({ where: { goalId: goal.id, status: "PENDING_APPROVAL" }, orderBy: { version: "desc" } });
    const approval = plan ? await tdb.approval.findFirst({ where: { businessId: business.id, status: "PENDING", payload: { path: ["planId"], equals: plan.id } } }) : null;
    const summary = plan ? await planApprovalSummary(plan.id) : null;
    // A plan job queued or running: the page shows "writing the plan" and polls until it's there.
    const working = (await db.job.count({ where: { businessId: business.id, type: { in: ["manager.plan", "approval.execute"] }, status: { in: ["PENDING", "RUNNING"] } } })) > 0;
    state = { kind: "planning", approvalId: approval?.id ?? null, planSummary: summary ? summary.summary.trim() : null, working };
    planLine = plan ? `v${plan.version} written · waiting for your OK` : null;
  } else if (goal?.status === "ACTIVE") {
    current = "DONE";
    state = { kind: "active" };
    const active = await tdb.plan.findFirst({ where: { goalId: goal.id, status: "ACTIVE" }, orderBy: { version: "desc" }, select: { version: true, hypothesis: true } });
    planLine = active ? `v${active.version} running · ${active.hypothesis}` : "approved";
  }
  const editable = canEdit && (goal?.status === "HIRING" || goal?.status === "PLANNING");

  return (
    <div className="space-y-5">
      <PageHeader
        title={state.kind === "active" ? "The brief" : "Hire Buna"}
        info={
          state.kind === "active"
            ? "What you and Buna agreed. Buna works to this until the deadline, then reviews it with you. Changes to a signed brief go through your approval: ask Buna in Telegram."
            : "A five-minute brief, like the first conversation with a new hire: the job, why it matters, how it's measured, where you are today, then Buna's plan. Edit any answer on the contract and the chat goes back to that step."
        }
        action={
          state.kind === "active" ? (
            <ButtonLink href="/app/goal" variant="secondary">
              Goal & plan <ArrowRight className="size-3.5" aria-hidden />
            </ButtonLink>
          ) : undefined
        }
      />
      <div className="grid gap-5 xl:h-[calc(100dvh-13.5rem)] xl:min-h-[480px] xl:grid-cols-[minmax(0,1fr)_minmax(0,400px)] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,460px)]">
        <HireChat entries={entries} state={state} canEdit={canEdit} ownerFirstName={ownerFirstName} current={current} />
        <Contract goal={goal} current={current} ownerName={user.name} cafe={business.name} editable={editable} planLine={planLine} />
      </div>
    </div>
  );
}
