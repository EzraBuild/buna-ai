import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { Badge, Card, Empty, PageHeader, Table } from "@/components/base";
import { Likelihood, Meter, StatusPill } from "@/components/charts";
import { computeForecast } from "@/lib/analytics/metrics";
import { addDays, addisDayKey, addisParts, businessNow, clockLabel, dayKeyToDate, shortDate, weekdayName } from "@/lib/time";
import { birr } from "@/lib/money";
import { ethiopianLabel } from "@/lib/calendar/ethiopian";
import { calendarContext } from "@/lib/agents/context";
import { windowLabel, offerWindowSchema } from "@/lib/attribution/offers";
import type { Plan } from "@/lib/runtime/plan-schema";

const taskLabel = (cap: string, inputs: { postType?: string; platforms?: string[] }) =>
  cap === "draft_post" ? `${(inputs.postType ?? "post").toLowerCase().replace(/_/g, " ")} post · ${(inputs.platforms ?? []).map((p) => p.toLowerCase()).join(", ")}` : cap.replace(/_/g, " ");

export default async function GoalPage() {
  const { business } = await requireAccess();
  const goal = await db.goal.findFirst({ where: { businessId: business.id, status: { not: "ABANDONED" } }, orderBy: { createdAt: "desc" } });
  if (!goal) {
    return (
      <div>
        <PageHeader title="Goal & plan" />
        <Empty title="No goal yet">Tell Buna what you want in Telegram. It will ask why, agree the measure with you, read your starting point and write a plan.</Empty>
      </div>
    );
  }
  const now = businessNow(business);
  const [f, plans, checkpoints, campaigns, cal] = await Promise.all([
    goal.status === "ACTIVE" ? computeForecast(business, goal) : Promise.resolve(null),
    db.plan.findMany({ where: { goalId: goal.id }, orderBy: { version: "desc" } }),
    db.checkpoint.findMany({ where: { goalId: goal.id, plan: { status: { in: ["ACTIVE", "PENDING_APPROVAL"] } } }, orderBy: { date: "asc" } }),
    db.campaign.findMany({ where: { goalId: goal.id }, include: { _count: { select: { codes: true, redemptions: true } } }, orderBy: { startsAt: "asc" } }),
    calendarContext(business, 14),
  ]);
  const current = plans.find((p) => p.status === "ACTIVE") ?? plans.find((p) => p.status === "PENDING_APPROVAL");
  const tasks = current ? await db.planTask.findMany({ where: { planId: current.id }, orderBy: { due: "asc" } }) : [];
  const days = Array.from({ length: 14 }, (_, i) => addisDayKey(addDays(now, i)));
  const calMap = new Map(cal.map((c) => [c.date, c]));
  const w = offerWindowSchema.safeParse(goal.window);
  const baseline = (goal.baseline ?? null) as { sources?: string[]; failures?: string[] } | null;

  return (
    <div className="space-y-5">
      <PageHeader title="Goal & plan" subtitle={<span>Status: <Badge>{goal.status.toLowerCase()}</Badge></span>} />
      <Card title="The goal">
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted-foreground">In your words</dt>
            <dd>&ldquo;{goal.jobText}&rdquo;</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Why it matters</dt>
            <dd>{goal.why ?? "-"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">The measure</dt>
            <dd className="font-medium">{goal.measureText ?? "-"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Off limits</dt>
            <dd>{goal.limits ?? "-"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Counted visits</dt>
            <dd>{w.success ? windowLabel(w.data) : "-"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Baseline {goal.baselineIsEstimate && <Badge tone="warn">estimate</Badge>}</dt>
            <dd className="text-espresso">{baseline?.sources?.join(" · ") || "-"}</dd>
          </div>
        </dl>
        {f && goal.target && (
          <div className="mt-4 space-y-2">
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="text-3xl font-semibold tabular-nums">{f.progress}</span>
              <span className="text-muted-foreground">of {goal.target}</span>
              <StatusPill status={f.status} />
              <span className="text-sm text-muted-foreground">{Math.round(f.probability * 100)}% likely to reach the target · expected at the deadline: about {f.expectedAtDeadline}</span>
            </div>
            <Meter value={f.progress} max={goal.target} title={`${f.progress} of ${goal.target} redeemed`} />
            <div className="pt-2">
              <Likelihood probability={f.probability} />
            </div>
            {goal.offersPaused && <p className="text-sm text-amber-800">New offers are paused: the goal looks out of reach. Move the deadline, lower the target or raise the budget.</p>}
          </div>
        )}
      </Card>

      {checkpoints.length > 0 && (
        <Card title="Checkpoints">
          <Table head={["Date", "Expected (cumulative)", "Actual", "Likelihood then"]}>
            {checkpoints.map((c) => (
              <tr key={c.id}>
                <td className="px-3 py-2">{shortDate(c.date)}</td>
                <td className="px-3 py-2 tabular-nums">{c.expectedRedemptions}</td>
                <td className="px-3 py-2 tabular-nums">{c.actualRedemptions ?? "-"}</td>
                <td className="px-3 py-2">{c.probability !== null ? `${Math.round(c.probability * 100)}%` : "-"}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {current && (
        <Card title={`The plan · v${current.version} ${current.status === "ACTIVE" ? "(running)" : "(waiting for your OK)"}`}>
          <p className="text-sm">
            <span className="text-muted-foreground">Hypothesis: </span>
            {current.hypothesis}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {current.workstreams.map((ws) => (
              <Badge key={ws} tone="info">
                {ws}
              </Badge>
            ))}
          </div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
            {days.map((d) => {
              const c = calMap.get(d);
              const dayTasks = tasks.filter((t) => addisDayKey(t.due) === d);
              const date = dayKeyToDate(d);
              const p = addisParts(date);
              return (
                <div key={d} className={`rounded-lg border p-2 text-xs ${c?.holidays.length ? "border-amber-300 bg-amber-50" : "border-border bg-white"}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-medium">
                      {weekdayName(date).slice(0, 3)} {shortDate(date)}
                    </span>
                    {c?.fasting && <span title="Fasting day">🌿</span>}
                  </div>
                  <div className="text-[10px] text-muted-foreground">{ethiopianLabel(p.year, p.month, p.day)}</div>
                  {c?.holidays.map((h) => (
                    <div key={h} className="mt-1 font-medium text-amber-900">
                      {h}
                    </div>
                  ))}
                  <ul className="mt-1 space-y-0.5">
                    {dayTasks.map((t) => (
                      <li key={t.id} className={t.status === "DONE" ? "text-muted-foreground line-through" : t.status === "FAILED" || t.status === "CANCELLED" ? "text-red-700" : ""} title={`${t.agent}: ${t.status.toLowerCase()}`}>
                        {clockLabel(addisParts(t.due).hour)} {taskLabel(t.capability, t.inputs as { postType?: string; platforms?: string[] })}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">🌿 fasting day · amber: holiday. Each post is drafted a day ahead, rendered by the Designer, and published at its time.</p>
        </Card>
      )}

      <Card title="Offers">
        {campaigns.length === 0 ? (
          <p className="text-sm text-muted-foreground">No offers yet. Each new offer waits for your OK.</p>
        ) : (
          <Table head={["Offer", "When", "Status", "Budget", "Claimed", "Redeemed", "TikTok code word"]}>
            {campaigns.map((c) => (
              <tr key={c.id}>
                <td className="px-3 py-2 font-medium">{c.offerText ?? c.name}</td>
                <td className="px-3 py-2">{offerWindowSchema.safeParse(c.window).success ? windowLabel(c.window as never) : "-"}, {shortDate(c.startsAt)}–{shortDate(c.endsAt)}</td>
                <td className="px-3 py-2">
                  <Badge tone={c.status === "ACTIVE" ? "good" : c.status === "PAUSED" ? "warn" : "neutral"}>{c.status.toLowerCase()}</Badge>
                </td>
                <td className="px-3 py-2 tabular-nums">{birr(c.budgetCents)}</td>
                <td className="px-3 py-2 tabular-nums">{c._count.codes}</td>
                <td className="px-3 py-2 tabular-nums">{c._count.redemptions}</td>
                <td className="px-3 py-2 font-mono text-xs">{c.codeWord ?? "-"}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Card title="Every change, and why" description="The plan is typed data. Each version records what changed and the reason; the first plan of every goal waits for your OK.">
        <ol className="relative ml-3 space-y-5 border-l-2 border-border pl-6">
          {plans.map((p) => {
            const plan = p.data as unknown as Plan;
            const tone = p.status === "ACTIVE" ? "good" : p.status === "INVALID" || p.status === "REJECTED" ? "bad" : p.status === "PENDING_APPROVAL" ? "warn" : "neutral";
            return (
              <li key={p.id} className="relative">
                <span className={`absolute -left-[33px] top-1 grid size-4 place-items-center rounded-full ring-4 ring-background ${p.status === "ACTIVE" ? "bg-good" : p.status === "INVALID" || p.status === "REJECTED" ? "bg-bad" : "bg-latte"}`} aria-hidden />
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-heading text-lg">Plan v{p.version}</span>
                  <Badge tone={tone}>{p.status.toLowerCase().replace("_", " ")}</Badge>
                  <span className="text-xs text-muted-foreground">{triggerLabel(p.trigger)} · {shortDate(p.createdAt)}</span>
                </div>
                <p className="mt-1 text-sm text-espresso">{p.reason}</p>
                {Array.isArray(p.diff) && p.version > 1 && (p.diff as string[]).length > 0 && (
                  <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
                    {(p.diff as string[]).slice(0, 6).map((d, i) => (
                      <li key={i}>· {d}</li>
                    ))}
                  </ul>
                )}
                {Array.isArray(p.validationErrors) && (
                  <ul className="mt-1.5 space-y-0.5 text-xs text-bad">
                    {(p.validationErrors as string[]).slice(0, 4).map((d, i) => (
                      <li key={i}>✕ {d}</li>
                    ))}
                  </ul>
                )}
                {plan?.tasks && <p className="mt-1 text-[11px] text-muted-foreground">{plan.tasks.length} tasks · {plan.campaigns?.length ?? 0} campaigns · {plan.workstreams?.join(", ")}</p>}
              </li>
            );
          })}
        </ol>
      </Card>
    </div>
  );
}

function triggerLabel(t: string | null): string {
  return (
    { FIRST: "first plan", CHECKPOINT: "behind at a checkpoint", INSIGHT: "a specialist's insight", OWNER_NOTE: "your note", OWNER_CHANGE: "your change", TASK_FAILED: "a task couldn't run", PLATFORM_LOST: "a platform disconnected", HORIZON: "extended for the next two weeks" } as Record<string, string>
  )[t ?? ""] ?? (t ?? "").toLowerCase();
}
