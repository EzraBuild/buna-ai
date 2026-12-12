import { requireAccess } from "@/lib/access";
import { Badge, ButtonLink, Card, Empty, Notice, PageHeader, Table } from "@/components/base";
import { PlanTimeline } from "../plan-timeline";
import { Likelihood, Meter, StatusPill } from "@/components/charts";
import { computeForecast } from "@/lib/analytics/metrics";
import { addDays, addisDayKey, addisParts, businessNow, clockLabel, dayKeyToDate, shortDate, weekdayName } from "@/lib/time";
import { birr } from "@/lib/money";
import { ethiopianLabel } from "@/lib/calendar/ethiopian";
import { calendarContext } from "@/lib/agents/context";
import { windowLabel, offerWindowSchema } from "@/lib/attribution/offers";

const taskLabel = (cap: string, inputs: { postType?: string; platforms?: string[] }) =>
  cap === "draft_post" ? `${(inputs.postType ?? "post").toLowerCase().replace(/_/g, " ")} post · ${(inputs.platforms ?? []).map((p) => p.toLowerCase()).join(", ")}` : cap.replace(/_/g, " ");

export default async function GoalPage() {
  const { business, tdb } = await requireAccess();
  const goal = await tdb.goal.findFirst({ where: { businessId: business.id, status: { not: "ABANDONED" } }, orderBy: { createdAt: "desc" } });
  if (!goal) {
    return (
      <div>
        <PageHeader eyebrow="Goal" title="Goal & plan" />
        <Empty title="No goal yet" action={<ButtonLink href="/app/hire" variant="accent">Hire Buna</ButtonLink>}>
          Tell Buna what you want, here or in Telegram. It asks why, agrees the measure with you, reads your starting point and writes a plan.
        </Empty>
      </div>
    );
  }
  const now = businessNow(business);
  const [f, plans, checkpoints, campaigns, cal] = await Promise.all([
    goal.status === "ACTIVE" ? computeForecast(business, goal) : Promise.resolve(null),
    tdb.plan.findMany({ where: { goalId: goal.id }, orderBy: { version: "desc" } }),
    tdb.checkpoint.findMany({ where: { goalId: goal.id, plan: { status: { in: ["ACTIVE", "PENDING_APPROVAL"] } } }, orderBy: { date: "asc" } }),
    tdb.campaign.findMany({ where: { goalId: goal.id }, include: { _count: { select: { codes: true, redemptions: true } } }, orderBy: { startsAt: "asc" } }),
    calendarContext(business, 14),
  ]);
  const current = plans.find((p) => p.status === "ACTIVE") ?? plans.find((p) => p.status === "PENDING_APPROVAL");
  const tasks = current ? await tdb.planTask.findMany({ where: { planId: current.id }, orderBy: { due: "asc" } }) : [];
  const days = Array.from({ length: 14 }, (_, i) => addisDayKey(addDays(now, i)));
  const calMap = new Map(cal.map((c) => [c.date, c]));
  const w = offerWindowSchema.safeParse(goal.window);
  const baseline = (goal.baseline ?? null) as { sources?: string[]; failures?: string[] } | null;

  const spec: [string, React.ReactNode][] = [
    ["Job", <>&ldquo;{goal.jobText}&rdquo;</>],
    ["Why", goal.why ?? "-"],
    ["Off limits", goal.limits ?? "-"],
    ["Measure", goal.target ? `${goal.target} extra customers, counted by redeemed codes` : "-"],
    ["Window", w.success ? windowLabel(w.data) : "-"],
    ["Deadline", goal.deadline ? shortDate(goal.deadline) : "-"],
    ["Budget", goal.budgetCents ? birr(goal.budgetCents) : "-"],
    ["Baseline", <>{baseline?.sources?.join(" · ") || "-"} {goal.baselineIsEstimate && <Badge tone="warn">estimate</Badge>}</>],
  ];

  return (
    <div className="space-y-4">
      <PageHeader eyebrow={<>Goal · {goal.status.toLowerCase()}</>} title="Goal & plan" subtitle={goal.measureText ?? undefined} />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)]">
        <Card label="Progress" title="Customers through the door">
          {f && goal.target ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
                <span className="text-5xl leading-none font-medium tracking-tight tabular-nums">{f.progress}</span>
                <span className="pb-1 font-mono text-sm text-dim">of {goal.target} redeemed</span>
                <StatusPill status={f.status} className="mb-1" />
                <span className="ml-auto pb-1 font-mono text-xs text-muted-foreground">heading for about {f.expectedAtDeadline}{goal.deadline ? ` by ${shortDate(goal.deadline)}` : ""}</span>
              </div>
              <div>
                <div className="relative">
                  <Meter value={f.progress} max={goal.target} accent title={`${f.progress} of ${goal.target} redeemed`} />
                  {checkpoints.map((c) => (
                    <span key={c.id} className="absolute -top-1 h-3.5 w-px bg-foreground/40" style={{ left: `${Math.min(100, (c.expectedRedemptions / goal.target!) * 100)}%` }} title={`Checkpoint ${shortDate(c.date)}: ${c.expectedRedemptions} expected`} aria-hidden />
                  ))}
                </div>
                <div className="mt-1.5 flex justify-between font-mono text-[10px] text-dim">
                  <span>0</span>
                  <span>ticks: checkpoints</span>
                  <span>{goal.target}</span>
                </div>
              </div>
              <Likelihood probability={f.probability} />
              {goal.offersPaused && <Notice tone="warn">New offers are paused: the goal looks out of reach. Move the deadline, lower the target or raise the budget.</Notice>}
            </div>
          ) : (
            <p className="text-[13px] text-muted-foreground">{goal.status === "HIRING" ? "The hiring chat is still going. Progress starts once the plan is approved." : goal.status === "PLANNING" ? "The plan is waiting for your OK." : "No forecast for this goal."}</p>
          )}
        </Card>
        <Card label="The agreed brief" title="Spec" flush>
          <dl className="divide-y divide-line">
            {spec.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-3 px-4 py-2 text-[13px]">
                <dt className="label-mono pt-0.5">{k}</dt>
                <dd className="min-w-0 text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <Card label="Checkpoints" title="Expected vs actual" flush>
          {checkpoints.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-muted-foreground">Checkpoints arrive with the plan.</p>
          ) : (
            <Table head={["Date", "Expected", "Actual", "Likely", ""]} className="border-0" compact>
              {checkpoints.map((c) => {
                const met = c.actualRedemptions !== null && c.actualRedemptions >= c.expectedRedemptions;
                return (
                  <tr key={c.id}>
                    <td className="font-mono text-[12px]">{shortDate(c.date)}</td>
                    <td className="font-mono tabular-nums">{c.expectedRedemptions}</td>
                    <td className="font-mono tabular-nums">{c.actualRedemptions ?? "-"}</td>
                    <td className="font-mono">{c.probability !== null ? `${Math.round(c.probability * 100)}%` : "-"}</td>
                    <td>{c.actualRedemptions === null ? <Badge>upcoming</Badge> : met ? <Badge tone="good">met</Badge> : <Badge tone="warn">behind</Badge>}</td>
                  </tr>
                );
              })}
            </Table>
          )}
        </Card>
        <Card label={`Offers · ${campaigns.length}`} title="Tracked offers" description="Each new offer waits for your OK. Claims reserve budget; redemptions spend it." flush>
          {campaigns.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-muted-foreground">No offers yet.</p>
          ) : (
            <Table head={["Offer", "When", "Status", "Budget", "Claimed", "Redeemed", "Code word"]} className="border-0">
              {campaigns.map((c) => (
                <tr key={c.id}>
                  <td className="font-medium">{c.offerText ?? c.name}</td>
                  <td className="font-mono text-[12px] text-muted-foreground">
                    {offerWindowSchema.safeParse(c.window).success ? windowLabel(c.window as never) : "-"}, {shortDate(c.startsAt)}–{shortDate(c.endsAt)}
                  </td>
                  <td>
                    <Badge tone={c.status === "ACTIVE" ? "good" : c.status === "PAUSED" ? "warn" : "neutral"}>{c.status.toLowerCase()}</Badge>
                  </td>
                  <td className="font-mono tabular-nums">{birr(c.budgetCents)}</td>
                  <td className="font-mono tabular-nums">{c._count.codes}</td>
                  <td className="font-mono tabular-nums">{c._count.redemptions}</td>
                  <td className="font-mono text-[12px]">{c.codeWord ?? "-"}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      {current && (
        <Card
          label={`Plan v${current.version} · ${current.status === "ACTIVE" ? "running" : "waiting for your OK"}`}
          title="Next 14 days"
          description={<><span className="text-dim">Hypothesis:</span> {current.hypothesis}</>}
          action={<span className="flex flex-wrap gap-1.5">{current.workstreams.map((ws) => <Badge key={ws}>{ws}</Badge>)}</span>}
        >
          <div className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-7">
            {days.map((d) => {
              const c = calMap.get(d);
              const dayTasks = tasks.filter((t) => addisDayKey(t.due) === d);
              const date = dayKeyToDate(d);
              const p = addisParts(date);
              const today = d === days[0];
              return (
                <div key={d} className={`min-h-28 bg-card p-2.5 text-xs ${c?.holidays.length ? "outline-1 -outline-offset-1 outline-dashed outline-line-strong" : ""}`}>
                  <div className="flex items-center justify-between">
                    <span className={`font-mono text-[11px] ${today ? "text-crema" : ""}`}>
                      {weekdayName(date).slice(0, 3)} {shortDate(date)}
                    </span>
                    {c?.fasting && (
                      <span className="font-mono text-[9px] uppercase tracking-wider text-dim" title="Fasting day: no meat or dairy in posts">
                        fast
                      </span>
                    )}
                  </div>
                  <div lang="am" className="text-[10px] text-dim">{ethiopianLabel(p.year, p.month, p.day)}</div>
                  {c?.holidays.map((h) => (
                    <div key={h} className="mt-1 text-[11px] font-medium">
                      {h}
                    </div>
                  ))}
                  <ul className="mt-1.5 space-y-1">
                    {dayTasks.map((t) => (
                      <li key={t.id} className={`leading-snug ${t.status === "DONE" ? "text-dim line-through" : t.status === "FAILED" || t.status === "CANCELLED" ? "text-bad" : "text-muted-foreground"}`} title={`${t.agent}: ${t.status.toLowerCase()}`}>
                        <span className="font-mono text-[10px] text-dim">{clockLabel(addisParts(t.due).hour)}</span> {taskLabel(t.capability, t.inputs as { postType?: string; platforms?: string[] })}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
          <p className="mt-2 font-mono text-[10px] text-dim">fast: fasting day · dashed: holiday · each post is drafted a day ahead, rendered by the Designer and published at its time</p>
        </Card>
      )}

      <Card label="Plan history" title="Every change, and why" description="The plan is typed data. Each version records what changed and the reason. The first plan of every goal waits for your OK." flush>
        <PlanTimeline businessId={business.id} goalId={goal.id} showDiff />
      </Card>
    </div>
  );
}
