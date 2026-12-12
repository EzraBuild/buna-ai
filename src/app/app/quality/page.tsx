import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/base";
import { DataTable } from "@/components/data-table";
import { shortDate, dayTimeLabel } from "@/lib/time";

type Summary = Record<string, { passed: number; failed: number; rubric?: number | null }>;

export default async function Quality() {
  const { business } = await requireAccess();
  const [evals, sims, approved, edited, skipped, handoffs, conversations] = await Promise.all([
    db.evalRun.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
    db.simRun.findMany({ orderBy: { createdAt: "desc" }, take: 16 }),
    db.post.count({ where: { businessId: business.id, approvedAt: { not: null } } }),
    db.post.count({ where: { businessId: business.id, edited: true } }),
    db.post.count({ where: { businessId: business.id, status: "SKIPPED" } }),
    db.conversation.count({ where: { businessId: business.id, handoffReason: { not: null } } }),
    db.conversation.count({ where: { businessId: business.id, kind: "customer" } }),
  ]);
  const editRate = approved + skipped ? (edited + skipped) / (approved + skipped) : null;
  const latest = evals[0];
  const latestSummary = (latest?.summary ?? {}) as Summary;
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Quality · evals and simulator" title="Quality" subtitle="Each agent has its own test set; a change that lowers a score doesn't ship. Live signals come from your edits and the Concierge's handoffs." />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="Posts approved" value={approved} />
        <Stat label="Edit or skip rate" value={editRate === null ? "-" : `${Math.round(editRate * 100)}%`} hint="rising = the Copywriter is drifting" tone={editRate !== null && editRate > 0.3 ? "warn" : undefined} />
        <Stat label="Concierge handoffs" value={handoffs} hint={conversations ? `${Math.round((handoffs / conversations) * 100)}% of conversations` : undefined} />
        <Stat label="Autonomy level" value={business.autonomyLevel} hint={`${business.approvedStreak} approved in a row`} />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card label="Latest eval run" title={latest ? `${latest.suite} · ${latest.model}` : "No eval runs stored yet"} action={latest && <Badge tone={latest.passed ? "good" : "bad"}>{latest.passed ? "passed" : "failed"}</Badge>}>
          {!latest ? (
            <Empty title="Run the eval suite">
              Run <code className="font-mono text-[12px]">npm run eval</code>. CI runs it on every pull request that touches prompts or agent code.
            </Empty>
          ) : (
            <>
              <ul className="space-y-2.5">
                {Object.entries(latestSummary).map(([agent, r]) => {
                  const total = r.passed + r.failed;
                  const pct = total ? Math.round((r.passed / total) * 100) : 0;
                  return (
                    <li key={agent} className="grid grid-cols-[6.5rem_1fr_4.5rem_3rem] items-center gap-3 text-[13px]">
                      <span className="font-mono text-[11px] uppercase tracking-wider">{agent}</span>
                      <span className="h-1.5 bg-faint" title={`${r.passed} of ${total} passed`}>
                        <span className={`block h-1.5 ${r.failed ? "bg-warn" : "bg-foreground"}`} style={{ width: `${pct}%` }} />
                      </span>
                      <span className="text-right font-mono text-[12px] tabular-nums">
                        {r.passed}/{total}
                      </span>
                      <span className="text-right font-mono text-[12px] tabular-nums text-muted-foreground" title="Rubric score, 1 to 5">
                        {r.rubric ? r.rubric.toFixed(1) : "-"}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-3 font-mono text-[11px] text-dim">
                {dayTimeLabel(latest.createdAt)} {shortDate(latest.createdAt)}
                {latest.gitSha ? ` · ${latest.gitSha.slice(0, 7)}` : ""} · prompts {Object.entries(latest.promptVersions as Record<string, string>).map(([k, v]) => `${k} ${v}`).join(" · ")}
              </p>
            </>
          )}
        </Card>
        <Card label={`Eval history · ${evals.length}`} title="Per prompt version" flush>
          {evals.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-muted-foreground">Each run is stored with its prompt versions, so a regression points at the change that caused it.</p>
          ) : (
            <Table head={["When", "Suite", "Model", "Result", "Commit"]} className="border-0">
              {evals.map((e) => (
                <tr key={e.id}>
                  <td className="font-mono text-[12px]">{shortDate(e.createdAt)}</td>
                  <td>{e.suite}</td>
                  <td className="font-mono text-[12px] text-muted-foreground">{e.model}</td>
                  <td>
                    <Badge tone={e.passed ? "good" : "bad"}>{e.passed ? "passed" : "failed"}</Badge>
                  </td>
                  <td className="font-mono text-[12px] text-dim">{e.gitSha ? e.gitSha.slice(0, 7) : "-"}</td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      <Card label={`Simulator · ${sims.length} runs`} title="Four simulated weeks per scenario" flush>
        <div className="p-3">
          <DataTable
            caption="Simulator scenario runs"
            searchPlaceholder="Search scenarios"
            tags={["pass", "fail"]}
            empty={<>No runs yet. Run <code className="font-mono text-[12px]">npm run sim</code>.</>}
            columns={[{ label: "When", sortable: true }, { label: "Scenario", sortable: true }, { label: "Result" }, { label: "Checks" }]}
            rows={sims.map((s) => {
              const checks = s.checks as { name: string; pass: boolean }[];
              return {
                key: s.id,
                tag: s.passed ? "pass" : "fail",
                text: `${s.scenario} ${checks.map((c) => c.name).join(" ")}`,
                sort: [s.createdAt.getTime(), s.scenario, s.passed ? 1 : 0, checks.filter((c) => c.pass).length],
                cells: [
                  <span key="w" className="font-mono text-[12px]">{shortDate(s.createdAt)}</span>,
                  <span key="s" className="font-mono text-[12px]">{s.scenario}</span>,
                  <Badge key="r" tone={s.passed ? "good" : "bad"}>{s.passed ? "pass" : "fail"}</Badge>,
                  <span key="c" className="flex flex-wrap gap-1">
                    {checks.map((c) => (
                      <span key={c.name} title={c.name} className={`inline-flex h-5 items-center border px-1.5 font-mono text-[10px] ${c.pass ? "border-line text-muted-foreground" : "border-bad/40 bg-bad/10 text-bad"}`}>
                        {c.pass ? "✓" : "✕"} {c.name.length > 34 ? `${c.name.slice(0, 32)}…` : c.name}
                      </span>
                    ))}
                  </span>,
                ],
              };
            })}
          />
        </div>
      </Card>
    </div>
  );
}
