/**
 * Writes docs/EVALS.md from the latest outputs in .eval-output/ (evals.json, sim.json, tests.json).
 *   npm run eval && npm run sim && npx vitest run --reporter=json --outputFile=.eval-output/tests.json \
 *     && npm run test:integration -- --reporter=json --outputFile=.eval-output/integration.json && npx tsx scripts/write-evals-md.ts
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

type EvalRow = { id: string; agent: string; title: string; passed: boolean; rubric: number | null; checks: { name: string; pass: boolean; detail?: string }[] };
type EvalOut = { at: string; live: boolean; model: string; versions: Record<string, string>; summary: Record<string, { passed: number; failed: number; rubric: number | null }>; gates: { name: string; pass: boolean; detail?: string; advisory?: boolean }[]; rows: EvalRow[] };
type SimOut = { at: string; live: boolean; results: { scenario: string; passed: boolean; checks: { name: string; pass: boolean; detail?: string }[]; summary: Record<string, unknown>; timeline: string[] }[] };
type TestOut = { numTotalTests: number; numPassedTests: number; numFailedTests: number; testResults: { name: string; assertionResults: { title: string; status: string; ancestorTitles: string[] }[] }[] };

const read = <T>(p: string): T | null => (existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as T) : null);
const scripted = read<EvalOut>(".eval-output/evals.json");
const live = read<EvalOut>(".eval-output/evals-live.json");
const sim = read<SimOut>(".eval-output/sim.json");
const tests = read<TestOut>(".eval-output/tests.json");
const integration = read<TestOut>(".eval-output/integration.json");
const day = (iso: string) => iso.slice(0, 10);
const yes = (b: boolean) => (b ? "✅" : "❌");

const lines: string[] = [
  "# Evals",
  "",
  "How Buna is tested, and the latest results. Regenerate with `npx tsx scripts/write-evals-md.ts` after `npm test`, `npm run test:integration`, `npm run eval` and `npm run sim` (see the header of that script).",
  "",
  "Three layers, as in DESIGN.md \"Evaluation\":",
  "",
  "1. **Tests (Vitest):** the five errors that must never happen each have a code check and a test, plus the goal loop end to end, unit tests, and the hardening suites (security, LLM safety, outside APIs, observability, privacy). The **integration suite** runs the concurrency and failure proofs on a real Postgres (docs/ENGINEERING.md).",
  `2. **The eval suite:** ${scripted?.rows.length ?? 41} fixed cases across three demo businesses (a café, a juice bar, an Amharic-speaking restaurant), one set per agent. Code checks always; a rubric judge (a separate Gemini call, 1 to 5) in live mode.`,
  "3. **The café simulator:** 8 scenarios of four simulated weeks each, with something going wrong in each, run on the real runtime.",
  "",
  "The **scripted model** is a deterministic stand-in for Gemini so all three run in CI without a key; it has to pass the same validator and checks. Live-model quality is the `--live` run.",
  "",
];

if (tests) {
  lines.push("## Tests", "", `**${tests.numPassedTests} of ${tests.numTotalTests} passed**${tests.numFailedTests ? ` (${tests.numFailedTests} failed)` : ""}.`, "");
  const never = tests.testResults.flatMap((f) => f.assertionResults).filter((a) => /^\d\. Never/.test(a.ancestorTitles[0] ?? ""));
  if (never.length) {
    lines.push("The errors that must never happen:", "", "| Guarantee | Test | Result |", "| --- | --- | --- |");
    for (const a of never) lines.push(`| ${a.ancestorTitles[0].replace(/^\d\. /, "")} | ${a.title} | ${a.status === "passed" ? "✅" : "❌"} |`);
    lines.push("");
  }
}

if (integration) {
  lines.push("## Integration suite (real Postgres)", "", `**${integration.numPassedTests} of ${integration.numTotalTests} passed**${integration.numFailedTests ? ` (${integration.numFailedTests} failed)` : ""}. Real connection pool, so the races in these tests are real.`, "", "| Suite | Test | Result |", "| --- | --- | --- |");
  for (const a of integration.testResults.flatMap((f) => f.assertionResults)) lines.push(`| ${a.ancestorTitles.join(" › ")} | ${a.title} | ${a.status === "passed" ? "✅" : "❌"} |`);
  lines.push("");
}

for (const [label, ev] of [["Eval suite: scripted model", scripted], ["Eval suite: live (Gemini)", live]] as const) {
  if (!ev) {
    if (label.includes("live")) lines.push(`## ${label}`, "", "Not run yet: needs `GEMINI_API_KEY`. Run `npm run eval -- --live` and save `.eval-output/evals.json` as `evals-live.json`.", "");
    continue;
  }
  lines.push(`## ${label}`, "", `Run ${day(ev.at)} with \`${ev.model}\`. Prompt versions: ${Object.entries(ev.versions).map(([k, v]) => `${k} \`${v}\``).join(", ")}.`, "");
  lines.push("| Agent | Cases passed | Failed | Rubric (1-5) |", "| --- | --- | --- | --- |");
  for (const [a, s] of Object.entries(ev.summary)) lines.push(`| ${a} | ${s.passed} | ${s.failed} | ${s.rubric ? s.rubric.toFixed(2) : "-"} |`);
  lines.push("", "Launch gates:", "", ...ev.gates.map((g) => `- ${g.pass || !g.advisory ? yes(g.pass) : "ℹ️"} ${g.name}${g.detail ? ` (${g.detail})` : ""}`), "");
  lines.push("<details><summary>Every case</summary>", "", "| Case | Agent | Result | Rubric |", "| --- | --- | --- | --- |");
  for (const r of ev.rows) lines.push(`| ${r.title} | ${r.agent} | ${yes(r.passed)}${r.passed ? "" : ` ${r.checks.filter((c) => !c.pass).map((c) => c.name).join("; ")}`} | ${r.rubric ? r.rubric.toFixed(1) : "-"} |`);
  lines.push("", "</details>", "");
}

if (sim) {
  lines.push("## Simulator", "", `Run ${day(sim.at)} (${sim.live ? "Gemini" : "scripted model"}). Each scenario plays four weeks from Monday 4 January 2027 (Genna and Timket fall inside), with customers responding to offer posts at rates set per platform, time of day and offer type, and a scripted owner.`, "");
  lines.push("| Scenario | Result | Redeemed | Posts | Plans | Checks |", "| --- | --- | --- | --- | --- | --- |");
  for (const r of sim.results) {
    const s = r.summary as { redemptions?: number; posts?: number; plans?: number };
    lines.push(`| ${r.scenario} | ${yes(r.passed)} | ${s.redemptions ?? "-"} | ${s.posts ?? "-"} | ${s.plans ?? "-"} | ${r.checks.map((c) => `${c.pass ? "✓" : "✕"} ${c.name}`).join("<br>")} |`);
  }
  lines.push("");
  const drop = sim.results.find((r) => r.scenario === "instagram-drop") ?? sim.results[0];
  if (drop) lines.push(`<details><summary>Timeline: ${drop.scenario}</summary>`, "", "```", ...drop.timeline.slice(0, 60), "```", "", "</details>", "");
}

lines.push(
  "## Judge calibration",
  "",
  "The rubric judge is only trusted once it agrees with people. Before the pilot, a café owner and Ezra label 100 posts by hand; the judge gates releases only if Cohen's kappa against those labels is 0.6 or more (`kappa()` in `evals/judge.ts`). Until then, rubric scores are reported but the code checks are the gate: `npm run eval -- --live` shows the rubric average without failing on it, and setting `JUDGE_CALIBRATED=1` once kappa reaches 0.6 makes it a launch gate.",
  "",
  "## Live signals",
  "",
  "The Quality screen shows the owner's edit-or-skip rate (a rising rate means the Copywriter is drifting; owner edits become voice examples) and the Concierge's handoff rate.",
  "",
);

writeFileSync("docs/EVALS.md", lines.join("\n"));
console.log("Wrote docs/EVALS.md");
