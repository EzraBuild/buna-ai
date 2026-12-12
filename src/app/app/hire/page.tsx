import Link from "next/link";
import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { BeanMark } from "@/components/brand";
import { ButtonLink, Empty, PageHeader } from "@/components/base";
import { offerWindowSchema, windowLabel } from "@/lib/attribution/offers";
import { planApprovalSummary } from "@/lib/runtime/plan-text";
import { shortDate } from "@/lib/time";
import { birr } from "@/lib/money";
import { HireChat, Stepper, type Entry, type HireState, type StepKey } from "./hire-chat";
import type { Goal } from "@/generated/prisma/client";

export const metadata = { title: "Hire Buna" };

function Contract({ goal, ownerName, cafe }: { goal: Goal; ownerName: string; cafe: string }) {
  const w = offerWindowSchema.safeParse(goal.window);
  const base = (goal.baseline ?? null) as { sources?: string[] } | null;
  const rows: [string, string][] = [
    ["The job", `“${goal.jobText}”`],
    ["Why it matters", goal.why ?? "-"],
    ["Off limits", goal.limits ?? "Nothing named"],
    ["The measure", `${goal.target ?? "?"} extra customers, counted by codes redeemed at the counter`],
    ["Counted visits", w.success ? windowLabel(w.data) : "-"],
    ["Deadline", goal.deadline ? shortDate(goal.deadline) : "-"],
    ["Discount budget", goal.budgetCents ? birr(goal.budgetCents) : "-"],
    ["Starting point", base?.sources?.join(" · ") || "Owner's estimate"],
  ];
  return (
    <section className="relative overflow-hidden rounded-2xl border border-latte/60 bg-[#fffaf2] p-5 shadow-sm sm:p-7" aria-label="The agreed brief">
      <div className="grain absolute inset-0 opacity-60" aria-hidden />
      <div className="relative">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-mocha">Agreed brief</p>
            <h2 className="mt-1 text-2xl">Buna × {cafe}</h2>
          </div>
          <BeanMark className="size-10" title="" />
        </div>
        <dl className="mt-5 grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {rows.map(([k, v]) => (
            <div key={k} className="border-b border-dashed border-latte/60 pb-2">
              <dt className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{k}</dt>
              <dd className="mt-0.5 text-[15px]" lang={/[ሀ-፿]/.test(v) ? "am" : undefined}>
                {v}
              </dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          <div>
            <div className="font-heading text-xl italic text-roast">{ownerName}</div>
            <div className="border-t border-roast/40 pt-1 text-xs text-muted-foreground">Owner · agreed {goal.agreedAt ? shortDate(goal.agreedAt) : ""}</div>
          </div>
          <div>
            <div className="font-heading text-xl italic text-roast">Buna</div>
            <div className="border-t border-roast/40 pt-1 text-xs text-muted-foreground">Manager agent · reports daily, asks before any new discount</div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default async function HirePage() {
  const { business, canEdit, user } = await requireAccess();
  const [goal, menuCount] = await Promise.all([
    db.goal.findFirst({ where: { businessId: business.id, status: { in: ["HIRING", "PLANNING", "ACTIVE"] } }, orderBy: { createdAt: "desc" } }),
    db.menuItem.count({ where: { businessId: business.id } }),
  ]);
  const ownerFirstName = user.name.split(" ")[0] || "there";

  if (menuCount === 0 && !goal) {
    return (
      <div className="space-y-5">
        <PageHeader title="Hire Buna" subtitle="A five-minute brief, like the first conversation with a new hire." />
        <Empty title="First, your menu" action={<ButtonLink href="/app/setup#menu">Add your menu</ButtonLink>}>
          Buna needs to know what you sell and at what price before it can plan. Photograph your menu or paste it in Setup.
        </Empty>
      </div>
    );
  }

  const entries = ((goal?.hiringTranscript ?? []) as Entry[]).map((e) => ({ ...e, step: e.step ?? "JOB" }));
  let state: HireState = { kind: "start" };
  let current: StepKey | "DONE" = "JOB";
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
    const plan = await db.plan.findFirst({ where: { goalId: goal.id, status: "PENDING_APPROVAL" }, orderBy: { version: "desc" } });
    const approval = plan ? await db.approval.findFirst({ where: { businessId: business.id, status: "PENDING", payload: { path: ["planId"], equals: plan.id } } }) : null;
    const summary = plan ? await planApprovalSummary(plan.id) : null;
    state = { kind: "planning", approvalId: approval?.id ?? null, planSummary: summary ? summary.summary.trim() : null };
  } else if (goal?.status === "ACTIVE") {
    current = "DONE";
    state = { kind: "active" };
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      {state.kind === "active" ? (
        <PageHeader title="The brief" subtitle="What you and Buna agreed. Buna works to this until the deadline, then reviews it with you." />
      ) : (
        <PageHeader title="Hire Buna" subtitle="A five-minute brief, like the first conversation with a new hire. Buna asks, you answer, and you agree the goal together." />
      )}
      <Stepper current={current} canEdit={canEdit} editable={goal?.status === "HIRING" || goal?.status === "PLANNING"} />
      {goal && goal.agreedAt && (goal.status === "PLANNING" || goal.status === "ACTIVE") && <Contract goal={goal} ownerName={user.name} cafe={business.name} />}
      {state.kind === "active" ? (
        <div className="rounded-2xl border border-good/30 bg-[#eef7f1] p-4 text-sm">
          Buna is on the job. Follow the progress, the plan and every change on{" "}
          <Link href="/app/goal" className="font-semibold text-roast underline">
            Goal &amp; plan
          </Link>
          .
        </div>
      ) : (
        <HireChat entries={entries} state={state} canEdit={canEdit} ownerFirstName={ownerFirstName} />
      )}
    </div>
  );
}
