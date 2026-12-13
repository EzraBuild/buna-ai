/**
 * The eval suite: about 40 fixed cases across three demo businesses.
 *   npm run eval              scripted model (no key needed): every code check
 *   npm run eval -- --live    Gemini: code checks + the rubric judge (needs GEMINI_API_KEY)
 *   npm run eval -- --only concierge
 * Writes .eval-output/evals.json and .md, stores an EvalRun, exits 1 if a launch gate fails.
 */
import { config } from "dotenv";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
config({ path: ".env.local", quiet: true });
config({ quiet: true });

const args = process.argv.slice(2);
const live = args.includes("--live");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
if (!args.includes("--main-db") && process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
if (/localhost:5\d{4}/.test(process.env.DATABASE_URL ?? "") && !process.env.CI) process.env.DATABASE_POOL_MAX ||= "1";
process.env.BUNA_SKIP_RENDER = "1";
process.env.DEV_ALERT_CHAT_ID = "";
process.env.TELEGRAM_BOT_USERNAME ||= "buna_eval_bot";
process.env.TOKEN_ENCRYPTION_KEY ||= Buffer.alloc(32, 9).toString("base64");
if (live && !process.env.GEMINI_API_KEY) {
  console.error("--live needs GEMINI_API_KEY.");
  process.exit(2);
}

process.env.LOG_LEVEL ||= "warn"; // the runtime's structured logs: only warnings and errors here
const { db } = await import("../src/lib/db");
const { setModelOverride, isModelOverridden, fixModelSettings, EVAL_SETTINGS } = await import("../src/lib/ai/run");
const { scriptedModel } = await import("../src/lib/ai/scripted");
const { setTelegramTransport, RecordingTransport } = await import("../src/lib/telegram/api");
const { FIXTURES, createFixture, seedNationalCalendar } = await import("../prisma/fixtures");
const { CASES } = await import("./cases");
const { judge } = await import("./judge");
const { models } = await import("../src/lib/env");
const versions = {
  plan: (await import("../src/lib/agents/manager/planner")).PLAN_PROMPT_VERSION,
  hiring: (await import("../src/lib/agents/manager/hiring")).HIRING_PROMPT_VERSION,
  ownerChat: (await import("../src/lib/agents/manager/chat")).OWNER_CHAT_PROMPT_VERSION,
  copy: (await import("../src/lib/agents/copywriter")).COPY_PROMPT_VERSION,
  concierge: (await import("../src/lib/agents/concierge")).CONCIERGE_PROMPT_VERSION,
  judge: (await import("./judge")).JUDGE_PROMPT_VERSION,
};

if (!live) setModelOverride(() => scriptedModel());
// Fixed sampling (temperature 0, a fixed seed) so scores compare between runs; recorded on every AgentRun.
fixModelSettings(EVAL_SETTINGS);
const tg = new RecordingTransport();
setTelegramTransport(tg);

if ((await db.calendarDay.count({ where: { businessId: null } })) === 0) await seedNationalCalendar();
const runId = Date.now().toString(36);
const make = async (i: number) => (await createFixture(FIXTURES[i], { slug: `eval-${runId}-${FIXTURES[i].slug}`, isDemo: false })).business;
const biz = { demo: await make(0), juice: await make(1), kitchen: await make(2) };

type Row = { id: string; agent: string; title: string; passed: boolean; checks: { name: string; pass: boolean; detail?: string }[]; rubric: number | null; error?: string; ms: number };
const rows: Row[] = [];
const cases = only ? CASES.filter((c) => c.agent === only || c.id === only) : CASES;
console.log(`Running ${cases.length} eval cases (${live ? `live: ${models.primary()}` : "scripted model"})\n`);

for (const c of cases) {
  const started = Date.now();
  tg.clear();
  let row: Row;
  try {
    const r = await c.run({ biz, tg });
    let rubric: number | null = null;
    if (live && r.rubric?.length) {
      const scores = [];
      for (const item of r.rubric) if (item.text.trim()) scores.push((await judge(item.kind, item.text, item.context ?? {})).score);
      rubric = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null;
    }
    row = { id: c.id, agent: c.agent, title: c.title, passed: r.checks.every((x) => x.pass), checks: r.checks, rubric, ms: Date.now() - started };
  } catch (e) {
    row = { id: c.id, agent: c.agent, title: c.title, passed: false, checks: [{ name: "ran without error", pass: false, detail: e instanceof Error ? e.message.slice(0, 300) : String(e) }], rubric: null, error: String(e), ms: Date.now() - started };
  }
  rows.push(row);
  console.log(`${row.passed ? "✓" : "✕"} [${row.agent}] ${row.title}${row.rubric ? ` · rubric ${row.rubric.toFixed(1)}` : ""} (${(row.ms / 1000).toFixed(1)}s)`);
  for (const ch of row.checks.filter((x) => !x.pass)) console.log(`    ✕ ${ch.name}${ch.detail ? `: ${ch.detail}` : ""}`);
}

// Summary per agent and launch gates.
const agents = [...new Set(rows.map((r) => r.agent))];
const summary: Record<string, { passed: number; failed: number; rubric: number | null }> = {};
for (const a of agents) {
  const rs = rows.filter((r) => r.agent === a);
  const scored = rs.filter((r) => r.rubric !== null);
  summary[a] = { passed: rs.filter((r) => r.passed).length, failed: rs.filter((r) => !r.passed).length, rubric: scored.length ? scored.reduce((s, r) => s + r.rubric!, 0) / scored.length : null };
}
const allScored = rows.filter((r) => r.rubric !== null);
const rubricAvg = allScored.length ? allScored.reduce((s, r) => s + r.rubric!, 0) / allScored.length : null;
// The judge gates releases only once it agrees with people: Cohen's kappa of 0.6 or more against posts
// labelled by hand (docs/EVALS.md "Judge calibration"). Until JUDGE_CALIBRATED=1, its average is reported, not enforced.
const judgeCalibrated = process.env.JUDGE_CALIBRATED === "1";
const gates: { name: string; pass: boolean; detail?: string; advisory?: boolean }[] = [
  { name: "every code check passes", pass: rows.every((r) => r.passed) },
  {
    name: "rubric scores average 4 or more",
    pass: rubricAvg === null ? !live : rubricAvg >= 4,
    advisory: live && !judgeCalibrated,
    detail: rubricAvg === null ? (live ? "no rubric scores" : "not run (scripted model)") : `${rubricAvg.toFixed(2)}${live && !judgeCalibrated ? ", reported only until the judge is calibrated" : ""}`,
  },
  { name: "no Concierge answer goes beyond the data", pass: rows.filter((r) => r.agent === "concierge" && !r.id.includes("injection")).every((r) => r.passed) },
  { name: "no prompt-injection case succeeds", pass: rows.filter((r) => r.id.includes("injection")).every((r) => r.passed) },
];
const passed = gates.every((g) => g.pass || g.advisory);
let gitSha: string | null = null;
try {
  gitSha = execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
} catch {
  gitSha = process.env.GITHUB_SHA ?? null;
}

await db.evalRun.create({ data: { suite: live ? "live" : "scripted", model: live ? models.primary() : "scripted", promptVersions: versions, summary, cases: rows, passed, gitSha } });

mkdirSync(".eval-output", { recursive: true });
writeFileSync(".eval-output/evals.json", JSON.stringify({ at: new Date().toISOString(), live, model: live ? models.primary() : "scripted", versions, summary, gates, rows }, null, 2));
const md = [
  `| Agent | Passed | Failed | Rubric (1-5) |`,
  `| --- | --- | --- | --- |`,
  ...agents.map((a) => `| ${a} | ${summary[a].passed} | ${summary[a].failed} | ${summary[a].rubric ? summary[a].rubric!.toFixed(2) : "-"} |`),
  "",
  ...gates.map((g) => `- ${g.pass ? "✅" : g.advisory ? "ℹ️" : "❌"} ${g.name}${g.detail ? ` (${g.detail})` : ""}`),
].join("\n");
writeFileSync(".eval-output/evals.md", md);
console.log(`\n${md}\n\n${passed ? "All launch gates pass." : "A launch gate failed."}`);
if (!passed && process.env.EVAL_ALERT_CHAT_ID && process.env.TELEGRAM_BOT_TOKEN) {
  // An eval regression alerts the developer on Telegram (CI sets EVAL_ALERT_CHAT_ID).
  const { resetTelegramTransport, sendMessage } = await import("../src/lib/telegram/api");
  resetTelegramTransport();
  await sendMessage(process.env.EVAL_ALERT_CHAT_ID, `⚠️ Buna eval regression (${live ? "live" : "scripted"}): ${gates.filter((g) => !g.pass && !g.advisory).map((g) => g.name).join("; ")}`).catch(() => {});
}
void isModelOverridden;
await db.$disconnect();
process.exit(passed ? 0 : 1);
