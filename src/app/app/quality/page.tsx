import { requireAccess } from "@/lib/access";
import { Badge, Card, Corners, Empty, PageHeader, Table } from "@/components/base";
import { Drawer } from "@/components/drawer";
import { DataTable } from "@/components/data-table";
import { shortDate, dayTimeLabel } from "@/lib/time";

export const metadata = { title: "Quality" };

type Summary = Record<string, { passed: number; failed: number; rubric?: number | null }>;

export default async function Quality() {
  const { business, tdb } = await requireAccess();
  const [evals, sims, approved, edited, skipped, handoffs, conversations] = await Promise.all([
    tdb.evalRun.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
    tdb.simRun.findMany({ orderBy: { createdAt: "desc" }, take: 16 }),
    tdb.post.count({ where: { businessId: business.id, approvedAt: { not: null } } }),
    tdb.post.count({ where: { businessId: business.id, edited: true } }),
    tdb.post.count({ where: { businessId: business.id, status: "SKIPPED" } }),
    tdb.conversation.count({ where: { businessId: business.id, handoffReason: { not: null } } }),
    tdb.conversation.count({ where: { businessId: business.id, kind: "customer" } }),
  ]);
  const editRate = approved + skipped ? (edited + skipped) / (approved + skipped) : null;
  const latest = evals[0];
  const latestSummary = (latest?.summary ?? {}) as Summary;
  // The newest run of each scenario.
  const latestSims = [...new Map(sims.map((x) => [x.scenario, x])).values()];
  const drawerBtn = "text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline";
  const signals: [string, string | number, string | undefined, boolean?][] = [
    ["Posts approved", approved, undefined],
    ["Edit or skip rate", editRate === null ? "-" : `${Math.round(editRate * 100)}%`, "Rising means the Copywriter is drifting", editRate !== null && editRate > 0.3],
    ["Concierge handoffs", handoffs, conversations ? `${Math.round((handoffs / conversations) * 100)}% of conversations` : undefined],
    ["Autonomy level", business.autonomyLevel, `${business.approvedStreak} approved in a row`],
  ];
  return (
    <div className="space-y-5">
      <PageHeader
        title="Quality"
        info="Each agent has its own test set, and CI runs it on every pull request: a change that lowers a score doesn't ship. The simulator runs four weeks per scenario against the never-happen rules. Live signals come from your edits and the Concierge's handoffs."
      />
      <section aria-label="Live signals" className="relative grid grid-cols-2 border border-line bg-card xl:grid-cols-4">
        <Corners />
        {signals.map(([label, value, hint, warn], i) => (
          <div key={label} className={`relative isolate min-w-0 p-5 ${i % 2 ? "border-l border-line" : ""} ${i >= 2 ? "max-xl:border-t max-xl:border-line xl:border-l" : ""}`}>
            <span className="dot-field" aria-hidden />
            <div className="text-[13px] text-muted-foreground">{label}</div>
            <div className={`mt-1.5 text-[26px] font-semibold leading-none tracking-tight tabular-nums ${warn ? "text-warn" : ""}`}>{value}</div>
            {hint && <div className="mt-1.5 truncate text-[12px] text-muted-foreground">{hint}</div>}
          </div>
        ))}
      </section>

      <div className="grid items-stretch gap-5 xl:grid-cols-2">
        <Card
          className="h-full"
          title="Evals"
          description={latest ? `Latest run · ${latest.suite} · ${latest.model}` : "No eval runs stored yet"}
          action={
            <span className="flex items-center gap-3">
              {latest && <Badge tone={latest.passed ? "good" : "bad"}>{latest.passed ? "passed" : "failed"}</Badge>}
              <Drawer title="Eval history" description="Each run is stored with its prompt versions, so a regression points at the change that caused it." trigger={`History · ${evals.length}`} triggerClassName={drawerBtn}>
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
              </Drawer>
            </span>
          }
        >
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
        <Card
          className="h-full"
          title="Simulator"
          description="Four simulated weeks per scenario, checked against the rules that must never break"
          flush
          action={
            <Drawer title="Simulator runs" description="Every scenario run and each check." width="max-w-3xl" trigger={`All runs · ${sims.length}`} triggerClassName={drawerBtn}>
              <div className="p-4">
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
            </Drawer>
          }
        >
          {latestSims.length === 0 ? (
            <div className="p-5">
              <Empty title="No simulator runs yet">
                Run <code className="font-mono text-[12px]">npm run sim</code>. CI runs it on every pull request.
              </Empty>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {latestSims.map((x) => {
                const checks = x.checks as { name: string; pass: boolean }[];
                const failed = checks.filter((c) => !c.pass);
                return (
                  <li key={x.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 px-5 py-2.5 text-[13px]">
                    <span className="min-w-0">
                      <span className="font-medium">{x.scenario}</span>
                      {failed.length > 0 && <span className="block truncate text-[12px] text-bad" title={failed.map((c) => c.name).join(", ")}>{failed.map((c) => c.name).join(", ")}</span>}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {checks.length - failed.length}/{checks.length} checks
                    </span>
                    <Badge tone={x.passed ? "good" : "bad"}>{x.passed ? "pass" : "fail"}</Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

    </div>
  );
}
