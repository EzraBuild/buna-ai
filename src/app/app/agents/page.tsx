import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { Badge, Card, Empty, PageHeader, Table } from "@/components/base";
import { dayTimeLabel, shortDate } from "@/lib/time";

export default async function Agents({ searchParams }: { searchParams: Promise<{ run?: string }> }) {
  const { business } = await requireAccess();
  const { run: runId } = await searchParams;
  const [board, runs, actions, selected] = await Promise.all([
    db.boardItem.findMany({ where: { businessId: business.id }, orderBy: { createdAt: "desc" }, take: 30 }),
    db.agentRun.findMany({ where: { businessId: business.id }, orderBy: { createdAt: "desc" }, take: 40 }),
    db.actionLog.findMany({ where: { businessId: business.id }, orderBy: { createdAt: "desc" }, take: 40 }),
    runId ? db.agentRun.findFirst({ where: { id: runId, businessId: business.id }, include: { steps: { orderBy: { idx: "asc" } } } }) : Promise.resolve(null),
  ]);
  return (
    <div className="space-y-5">
      <PageHeader title="Agents" subtitle="One Manager, five specialists. They don't call each other: they post to this board, and the Manager decides." />

      <Card title="The board: insights and hand-offs">
        {board.length === 0 ? (
          <Empty title="Nothing on the board yet">The Scout posts holidays and weather, the Concierge posts what customers keep asking, the Analyst posts what&apos;s working.</Empty>
        ) : (
          <ul className="space-y-2">
            {board.map((b) => (
              <li key={b.id} className="rounded-lg border border-border p-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="info">{b.fromAgent} → {b.toAgent}</Badge>
                  <Badge tone={b.kind === "TASK_FAILED" ? "bad" : b.kind === "RETURN" ? "warn" : "neutral"}>{b.kind.toLowerCase().replace("_", " ")}</Badge>
                  {b.fromCustomer && <Badge tone="warn">from customers</Badge>}
                  <span className="font-medium">{b.title}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{shortDate(b.createdAt)} · {b.status.toLowerCase()}</span>
                </div>
                <p className="mt-1 text-muted-foreground">{b.body}</p>
                {b.resolution && <p className="mt-1 text-xs text-emerald-700">Manager: {b.resolution}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Policy gate: every outside action">
        {actions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No actions yet.</p>
        ) : (
          <Table head={["When", "Capability", "Tier", "Decision", "By", "Reason"]}>
            {actions.map((a) => (
              <tr key={a.id}>
                <td className="px-3 py-2 text-xs">{dayTimeLabel(a.createdAt)}</td>
                <td className="px-3 py-2 font-mono text-xs">{a.capability}</td>
                <td className="px-3 py-2"><Badge tone={a.tier === "IMPORTANT" ? "warn" : "neutral"}>{a.tier.toLowerCase()}</Badge></td>
                <td className="px-3 py-2"><Badge tone={a.decision === "EXECUTED" ? "good" : a.decision === "REFUSED" || a.decision === "FAILED" ? "bad" : "info"}>{a.decision.toLowerCase().replace(/_/g, " ")}</Badge></td>
                <td className="px-3 py-2 text-xs">{a.actor}</td>
                <td className="max-w-xs truncate px-3 py-2 text-xs text-muted-foreground" title={a.reason}>{a.reason}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Card title="Agent runs (traces)">
        {runs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No runs yet.</p>
        ) : (
          <Table head={["When", "Agent", "Purpose", "Prompt version", "Model", "Tokens", "Time", "Status"]}>
            {runs.map((r) => (
              <tr key={r.id} className={selected?.id === r.id ? "bg-amber-50" : ""}>
                <td className="px-3 py-2 text-xs">
                  <a href={`/app/agents?run=${r.id}#trace`} className="text-roast underline">{dayTimeLabel(r.createdAt)}</a>
                </td>
                <td className="px-3 py-2">{r.agent}</td>
                <td className="px-3 py-2 text-xs">{r.purpose.replace(/_/g, " ")}</td>
                <td className="px-3 py-2 font-mono text-xs">{r.promptVersion}</td>
                <td className="px-3 py-2 font-mono text-xs">{r.model}</td>
                <td className="px-3 py-2 text-xs tabular-nums">{r.inputTokens ?? "-"} / {r.outputTokens ?? "-"}</td>
                <td className="px-3 py-2 text-xs tabular-nums">{r.durationMs ? `${(r.durationMs / 1000).toFixed(1)}s` : "-"}</td>
                <td className="px-3 py-2"><Badge tone={r.status === "OK" ? "good" : r.status === "ERROR" ? "bad" : "neutral"}>{r.status.toLowerCase()}</Badge></td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {selected && (
        <Card title={`Trace: ${selected.agent} · ${selected.purpose}${selected.planVersion ? ` · plan v${selected.planVersion}` : ""}`}>
          <span id="trace" />
          <ol className="space-y-2">
            {selected.steps.map((s) => (
              <li key={s.id} className="rounded-lg border border-border p-2">
                <div className="text-xs font-medium">
                  {s.idx}. {s.kind} · {s.name}
                </div>
                <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded bg-secondary/60 p-2 text-[11px] text-espresso">{JSON.stringify(s.data, null, 2).slice(0, 8000)}</pre>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </div>
  );
}
