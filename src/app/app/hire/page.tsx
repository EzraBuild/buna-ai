import { db } from "@/lib/db";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requireAccess } from "@/lib/access";
import { ButtonLink, Empty, PageHeader } from "@/components/base";
import { offerWindowSchema, windowLabel } from "@/lib/attribution/offers";
import { planApprovalSummary } from "@/lib/runtime/plan-text";
import { shortDate } from "@/lib/time";
import { birr } from "@/lib/money";
import { cn } from "@/lib/utils";
import { EditStep, HireChat, Stepper, type Entry, type HireState } from "./hire-chat";
import { STEPS, type StepKey } from "./steps";
import type { Goal } from "@/generated/prisma/client";

export const metadata = { title: "Hire Buna" };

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
  return (
    <section className="relative min-w-0 border border-line bg-card xl:sticky xl:top-16" aria-label="Goal contract">
      <div className="flex h-10 items-center justify-between border-b border-line px-4">
        <span className="label-mono">Goal contract</span>
        <span className={cn("font-mono text-[10px] uppercase tracking-wider", signed ? "text-crema" : agreed ? "text-foreground" : "text-dim")}>{signed ? "signed" : agreed ? "measure agreed" : `draft · ${filled}/${rows.length}`}</span>
      </div>
      <div className="relative px-4 pb-3 pt-4">
        <div className="label-mono">Buna × {cafe}</div>
        <h2 className={cn("mt-1 text-xl tracking-tight", signed && "pr-28")}>{goal?.measureText && agreed ? goal.measureText : "The brief, filling in as you answer"}</h2>
        {signed && (
          <div className="pointer-events-none absolute right-4 top-3 rotate-[-6deg] border-2 border-crema px-2.5 py-1 text-center font-mono text-crema" aria-label={`Signed ${goal?.agreedAt ? shortDate(goal.agreedAt) : ""}`}>
            <div className="text-[13px] font-medium uppercase tracking-[0.2em]">Signed</div>
            <div className="text-[10px]">{goal?.agreedAt ? shortDate(goal.agreedAt) : ""}</div>
          </div>
        )}
      </div>
      <dl className="divide-y divide-line border-y border-line">
        {rows.map((r) => (
          <div key={r.key} className={cn("grid grid-cols-[5.75rem_1fr_auto] items-baseline gap-3 px-4 py-2 text-[13px]", !r.value && "text-dim")}>
            <dt className="label-mono">{r.label}</dt>
            <dd lang={r.value && /[ሀ-፿]/.test(r.value) ? "am" : undefined} className="min-w-0">
              {r.value ?? <span className="font-mono text-[11px]">{current === r.step ? "▍ in the chat now" : "waiting"}</span>}
            </dd>
            <span>{editable && r.value && r.edit && <EditStep to={r.edit} label={r.label.toLowerCase()} />}</span>
          </div>
        ))}
      </dl>
      <div className="grid grid-cols-2 gap-4 px-4 py-4">
        <div>
          <div className={cn("h-7 text-[15px] italic", agreed ? "text-foreground" : "text-dim")}>{agreed ? ownerName : ""}</div>
          <div className="border-t border-line-strong pt-1 font-mono text-[10px] text-dim">Owner · {agreed && goal?.agreedAt ? `agreed ${shortDate(goal.agreedAt)}` : "not agreed yet"}</div>
        </div>
        <div>
          <div className={cn("h-7 text-[15px] italic", agreed ? "text-foreground" : "text-dim")}>{agreed ? "Buna" : ""}</div>
          <div className="border-t border-line-strong pt-1 font-mono text-[10px] text-dim">Manager agent · reports daily</div>
        </div>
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
  const stepNo = current === "DONE" ? 5 : STEPS.findIndex((s) => s.key === current) + 1;
  const editable = canEdit && (goal?.status === "HIRING" || goal?.status === "PLANNING");

  return (
    <div className="space-y-4">
      {state.kind === "active" ? (
        <PageHeader
          eyebrow="The brief · signed"
          title="The brief"
          subtitle="What you and Buna agreed. Buna works to this until the deadline, then reviews it with you."
          action={
            <ButtonLink href="/app/goal" variant="secondary">
              Goal & plan <ArrowRight className="size-3.5" aria-hidden />
            </ButtonLink>
          }
        />
      ) : (
        <PageHeader eyebrow={`Hiring · step ${stepNo} of 5`} title="Hire Buna" subtitle="A five-minute brief, like the first conversation with a new hire. Buna asks, you answer, and the contract on the right fills in." />
      )}
      <Stepper current={current} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,440px)] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
        <HireChat entries={entries} state={state} canEdit={canEdit} ownerFirstName={ownerFirstName} />
        <div className="space-y-3">
          <Contract goal={goal} current={current} ownerName={user.name} cafe={business.name} editable={editable} planLine={planLine} />
          {state.kind === "active" ? (
            <p className="font-mono text-[11px] text-dim">
              Changes to a signed brief go through your approval. Ask Buna in Telegram, or see{" "}
              <Link href="/app/goal" className="text-muted-foreground underline underline-offset-4 hover:text-foreground">
                Goal &amp; plan
              </Link>
              .
            </p>
          ) : (
            <p className="font-mono text-[11px] text-dim">Edit any answer on the contract: the chat goes back to that step.</p>
          )}
        </div>
      </div>
    </div>
  );
}
