import Link from "next/link";
import { requireAccess } from "@/lib/access";
import { Badge, Card, Corners, Empty, PageHeader } from "@/components/base";
import { Drawer } from "@/components/drawer";
import { DataTable } from "@/components/data-table";
import { dayTimeLabel, shortDate } from "@/lib/time";
import { cn } from "@/lib/utils";
import { AGENTS } from "@/lib/runtime/plan-schema";

const ROLE: Record<string, string> = {
  manager: "Writes the plan, leads the team, replans",
  scout: "Holidays, weather and competitors",
  copywriter: "Posts in Amharic and English",
  designer: "An image for every post",
  concierge: "Answers customers in Telegram",
  analyst: "Progress, forecast, what works",
};

const drawerBtn = "inline-flex h-9 items-center gap-2 border border-line-strong bg-card px-3 text-[13px] transition-colors hover:bg-accent";

const kindTone = (k: string) => (k === "error" ? "bad" : k === "policy" ? "warn" : k === "validation" ? "info" : k === "output" ? "good" : "neutral");

export default async function Agents({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  const { business, tdb } = await requireAccess();
  const { run: runId } = await searchParams;
  const [board, runs, actions, perAgent] = await Promise.all([
    tdb.boardItem.findMany({ where: { businessId: business.id }, orderBy: { createdAt: "desc" }, take: 30 }),
    tdb.agentRun.findMany({ where: { businessId: business.id }, orderBy: { createdAt: "desc" }, take: 80 }),
    tdb.actionLog.findMany({ where: { businessId: business.id }, orderBy: { createdAt: "desc" }, take: 120 }),
    tdb.agentRun.groupBy({ by: ["agent"], where: { businessId: business.id }, _count: true, _max: { createdAt: true } }),
  ]);
  const stats = new Map(perAgent.map((a) => [a.agent, a]));
  const openBoard = board.filter((b) => b.status === "OPEN").length;
  const waitingActions = actions.filter((a) => a.decision === "QUEUED_FOR_APPROVAL").length;
  const selectedId = runId;
  const selected = selectedId ? await tdb.agentRun.findFirst({ where: { id: selectedId, businessId: business.id }, include: { steps: { orderBy: { idx: "asc" } } } }) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Agents"
        info="One Manager and five specialists. They don't call each other: they post to a shared board, and the Manager decides. Every run is traced step by step, and every outside action passes the policy gate."
        action={
          <div className="flex flex-wrap gap-2">
            <Drawer title="The board" description="Insights and hand-offs between agents. The Manager reads it and decides." trigger={<>Board <span className="font-mono text-[12px] text-muted-foreground">{openBoard}</span></>} triggerClassName={drawerBtn}>
              {board.length === 0 ? (
                <div className="p-6">
                  <Empty title="Nothing on the board yet">The Scout posts holidays and weather, the Concierge posts what customers keep asking, the Analyst posts what&apos;s working.</Empty>
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {board.map((b) => (
                    <li key={b.id} className="space-y-1.5 px-6 py-4 text-[13px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge mono>
                          {b.fromAgent} → {b.toAgent}
                        </Badge>
                        <Badge tone={b.kind === "TASK_FAILED" ? "bad" : b.kind === "RETURN" ? "warn" : "neutral"}>{b.kind.toLowerCase().replace("_", " ")}</Badge>
                        {b.fromCustomer && <Badge tone="warn">from customers</Badge>}
                        <span className="ml-auto text-[12px] text-muted-foreground">
                          {shortDate(b.createdAt)} · {b.status.toLowerCase()}
                        </span>
                      </div>
                      <p className="font-medium">{b.title}</p>
                      <p className="text-muted-foreground">{b.body}</p>
                      {b.resolution && (
                        <p className="text-[12px] text-good">
                          <span className="text-muted-foreground">Manager:</span> {b.resolution}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Drawer>
            <Drawer title="Policy gate" description="Every outside action, with its risk tier and the decision. Tiers come from the capability, never from the model." width="max-w-3xl" trigger={<>Policy gate <span className="font-mono text-[12px] text-muted-foreground">{waitingActions ? `${waitingActions} waiting` : actions.length}</span></>} triggerClassName={drawerBtn}>
              <div className="p-4">
          <DataTable
            caption="Policy gate decisions"
            searchPlaceholder="Search capability or reason"
            tags={["executed", "waiting", "refused", "failed"]}
            empty="No actions yet."
            columns={[{ label: "When", sortable: true }, { label: "Capability", sortable: true }, { label: "Tier", sortable: true }, { label: "Decision" }, { label: "By" }, { label: "Reason" }]}
            rows={actions.map((a) => {
              const d = a.decision === "QUEUED_FOR_APPROVAL" ? "waiting" : a.decision.toLowerCase();
              return {
                key: a.id,
                tag: d,
                text: `${a.capability} ${a.reason} ${a.actor}`,
                sort: [a.createdAt.getTime(), a.capability, a.tier === "IMPORTANT" ? 3 : a.tier === "NOTABLE" ? 2 : 1, d, a.actor, a.reason],
                cells: [
                  <span key="w" className="font-mono text-[12px]">{shortDate(a.createdAt)} {dayTimeLabel(a.createdAt).split(" ").slice(-2).join(" ")}</span>,
                  <span key="c" className="font-mono text-[12px]">{a.capability}</span>,
                  <Badge key="t" tone={a.tier === "IMPORTANT" ? "warn" : "neutral"}>{a.tier.toLowerCase()}</Badge>,
                  <Badge key="d" tone={d === "executed" ? "good" : d === "refused" || d === "failed" ? "bad" : "info"}>{d}</Badge>,
                  <span key="b" className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{a.actor}</span>,
                  <span key="r" className="block max-w-md truncate text-muted-foreground" title={a.reason}>{a.reason}</span>,
                ],
              };
            })}
          />
              </div>
            </Drawer>
          </div>
        }
      />

      <section aria-label="The team" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {AGENTS.map((agent) => {
          const st = stats.get(agent);
          return (
            <div key={agent} className="relative flex min-w-0 flex-col border border-line bg-card p-4">
              <Corners />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-semibold capitalize tracking-tight">{agent}</span>
                {agent === "manager" && <Badge tone="brand">lead</Badge>}
              </div>
              <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{ROLE[agent]}</p>
              <div className="mt-auto flex items-baseline justify-between gap-2 pt-4 text-[12px] text-muted-foreground">
                <span>
                  <span className="text-[18px] font-semibold tabular-nums text-foreground">{st?._count ?? 0}</span> runs
                </span>
                <span className="tabular-nums">{st?._max.createdAt ? shortDate(st._max.createdAt) : "-"}</span>
              </div>
            </div>
          );
        })}
      </section>

      <div id="trace">
        <Card title="Every agent run" description="Pick a run to see each step: the prompt, the model call, validation, the policy gate and the output." flush>
          <div className="p-3">
            <DataTable
              caption="Agent runs"
              searchPlaceholder="Search agent or purpose"
              tags={[...new Set(runs.map((r) => r.agent))]}
              empty="No runs yet."
              columns={[{ label: "When", sortable: true }, { label: "Agent" }, { label: "Purpose" }, { label: "Prompt" }, { label: "Tokens", sortable: true, align: "right" }, { label: "Time", sortable: true, align: "right" }, { label: "Status" }]}
              rows={runs.map((r) => ({
                key: r.id,
                tag: r.agent,
                text: `${r.agent} ${r.purpose} ${r.promptVersion} ${r.model}`,
                sort: [r.createdAt.getTime(), r.agent, r.purpose, r.promptVersion, (r.inputTokens ?? 0) + (r.outputTokens ?? 0), r.durationMs ?? 0, r.status],
                cells: [
                  <Link key="w" href={`/app/agents?run=${r.id}`} scroll={false} className={cn("font-mono text-[12px] underline-offset-4 hover:underline", selected?.id === r.id ? "text-crema" : "")} aria-current={selected?.id === r.id ? "true" : undefined}>
                    {shortDate(r.createdAt)} {dayTimeLabel(r.createdAt).split(" ").slice(-2).join(" ")}
                  </Link>,
                  <span key="a" className="font-mono text-[11px] uppercase tracking-wider">{r.agent}</span>,
                  <span key="p" className="text-muted-foreground">{r.purpose.replace(/_/g, " ")}</span>,
                  <span key="v" className="font-mono text-[11px] text-dim">{r.promptVersion}</span>,
                  <span key="t" className="font-mono text-[12px] tabular-nums text-muted-foreground">{r.inputTokens ?? "-"} / {r.outputTokens ?? "-"}</span>,
                  <span key="d" className="font-mono text-[12px] tabular-nums text-muted-foreground">{r.durationMs ? `${(r.durationMs / 1000).toFixed(1)}s` : "-"}</span>,
                  <Badge key="s" tone={r.status === "OK" ? "good" : r.status === "ERROR" ? "bad" : "info"}>{r.status.toLowerCase()}</Badge>,
                ],
              }))}
            />
          </div>
        </Card>
      </div>

      {selected && (
        <Drawer
          defaultOpen
          closeHref="/app/agents"
          width="max-w-2xl"
          title={`${selected.agent} · ${selected.purpose.replace(/_/g, " ")}${selected.planVersion ? ` · plan v${selected.planVersion}` : ""}`}
          description={`${shortDate(selected.createdAt)} ${dayTimeLabel(selected.createdAt).split(" ").slice(-2).join(" ")}`}
        >
          {!selected ? (
            <p className="px-4 py-6 text-[13px] text-muted-foreground">Pick a run to see each step: the prompt, the model call, validation, the policy gate and the output.</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-b border-line px-4 py-2 font-mono text-[11px] text-dim">
                <span>{selected.model}</span>
                <span>{selected.promptVersion}</span>
                <span>{selected.durationMs ? `${(selected.durationMs / 1000).toFixed(1)}s` : "-"}</span>
                <span>
                  {selected.inputTokens ?? "-"} in / {selected.outputTokens ?? "-"} out
                </span>
              </div>
              {selected.error && <p className="border-b border-line border-l-2 border-l-bad bg-bad/[0.07] px-4 py-2 text-[13px]">{selected.error}</p>}
              <ol className="relative">
                {selected.steps.length === 0 && <li className="px-4 py-6 text-[13px] text-muted-foreground">This run recorded no steps.</li>}
                {selected.steps.map((s, i) => (
                  <li key={s.id} className="relative grid grid-cols-[1.75rem_1fr] gap-2 px-4 py-2.5">
                    <span className="relative flex justify-center" aria-hidden>
                      {i < selected.steps.length - 1 && <span className="absolute top-5 -bottom-5 w-px bg-line" />}
                      <span className="relative grid size-5 place-items-center border border-line-strong bg-background font-mono text-[10px]">{s.idx}</span>
                    </span>
                    <details className="group min-w-0" open={i === selected.steps.length - 1}>
                      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 [&::-webkit-details-marker]:hidden">
                        <Badge tone={kindTone(s.kind)} mono>
                          {s.kind.replace("_", " ")}
                        </Badge>
                        <span className="text-[13px]">{s.name}</span>
                        <span className="ml-auto font-mono text-[10px] text-dim group-open:hidden">show</span>
                      </summary>
                      <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words border border-line bg-background p-2.5 font-mono text-[11px] text-muted-foreground">{JSON.stringify(s.data, null, 2).slice(0, 8000)}</pre>
                    </details>
                  </li>
                ))}
              </ol>
            </>
          )}
        </Drawer>
      )}
    </div>
  );
}
