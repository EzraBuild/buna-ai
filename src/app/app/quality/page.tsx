import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/base";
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
  return (
    <div className="space-y-5">
      <PageHeader title="Quality" subtitle="Each agent has its own test set; a change that lowers a score doesn't ship. Live signals come from your edits and the Concierge's handoffs." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Posts approved" value={approved} />
        <Stat label="Edit or skip rate" value={editRate === null ? "-" : `${Math.round(editRate * 100)}%`} hint="rising = the Copywriter is drifting" tone={editRate !== null && editRate > 0.3 ? "warn" : undefined} />
        <Stat label="Concierge handoffs" value={handoffs} hint={conversations ? `${Math.round((handoffs / conversations) * 100)}% of conversations` : undefined} />
        <Stat label="Autonomy level" value={business.autonomyLevel} hint={`${business.approvedStreak} approved in a row`} />
      </div>

      <Card title="Eval runs (per prompt version)">
        {evals.length === 0 ? (
          <Empty title="No eval runs stored yet">Run <code>npm run eval</code>; CI runs it on every pull request that touches prompts or agent code.</Empty>
        ) : (
          <ul className="space-y-3">
            {evals.map((e) => {
              const s = e.summary as Summary;
              return (
                <li key={e.id} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={e.passed ? "good" : "bad"}>{e.passed ? "passed" : "failed"}</Badge>
                    <span className="font-medium">{e.suite}</span>
                    <span className="font-mono text-xs text-muted-foreground">{e.model}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{dayTimeLabel(e.createdAt)} {shortDate(e.createdAt)}{e.gitSha ? ` · ${e.gitSha.slice(0, 7)}` : ""}</span>
                  </div>
                  <Table head={["Agent", "Passed", "Failed", "Rubric (1-5)"]}>
                    {Object.entries(s).map(([agent, r]) => (
                      <tr key={agent}>
                        <td className="px-3 py-1.5">{agent}</td>
                        <td className="px-3 py-1.5 tabular-nums">{r.passed}</td>
                        <td className="px-3 py-1.5 tabular-nums">{r.failed}</td>
                        <td className="px-3 py-1.5 tabular-nums">{r.rubric ? r.rubric.toFixed(2) : "-"}</td>
                      </tr>
                    ))}
                  </Table>
                  <p className="mt-1 text-xs text-muted-foreground">Prompts: {Object.entries(e.promptVersions as Record<string, string>).map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <Card title="Simulator scenarios (four simulated weeks each)">
        {sims.length === 0 ? (
          <p className="text-sm text-muted-foreground">Run <code>npm run sim</code>.</p>
        ) : (
          <Table head={["When", "Scenario", "Result", "Checks"]}>
            {sims.map((s) => {
              const checks = s.checks as { name: string; pass: boolean }[];
              return (
                <tr key={s.id}>
                  <td className="px-3 py-2 text-xs">{shortDate(s.createdAt)}</td>
                  <td className="px-3 py-2">{s.scenario}</td>
                  <td className="px-3 py-2"><Badge tone={s.passed ? "good" : "bad"}>{s.passed ? "pass" : "fail"}</Badge></td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{checks.map((c) => `${c.pass ? "✓" : "✕"} ${c.name}`).join(" · ")}</td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
    </div>
  );
}
