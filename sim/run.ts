/**
 * Run the café simulator.
 *   npm run sim                         all 8 scenarios, scripted model, test database
 *   npm run sim -- --scenario steady    one scenario
 *   npm run sim -- --live               use Gemini instead of the scripted model
 *   npm run demo:month                  reset the demo café and play the simulated month into it,
 *                                       with real images (for the live demo)
 */
import { config } from "dotenv";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
config({ path: ".env.local", quiet: true });
config({ quiet: true });

const args = process.argv.slice(2);
const arg = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : "true") : null;
};
if (!arg("main-db") && process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
if (/localhost:5\d{4}/.test(process.env.DATABASE_URL ?? "") && !process.env.CI) process.env.DATABASE_POOL_MAX ||= "1";
process.env.DEV_ALERT_CHAT_ID = "";
process.env.LOG_LEVEL ||= "warn"; // the runtime's structured logs: only warnings and errors here
if (process.argv.includes("--render")) process.env.BUNA_SKIP_RENDER = "0"; // the demo month renders real images
process.env.BUNA_SKIP_RENDER ??= "1"; // rendering is tested on its own; the sim measures the runtime
process.env.RATING_DELAY_MINUTES = "0";
process.env.TELEGRAM_BOT_USERNAME ||= "buna_sim_bot";
process.env.TOKEN_ENCRYPTION_KEY ||= Buffer.alloc(32, 7).toString("base64");

// One run at a time: two runs share the test database and the simulated owner's Telegram id, and would corrupt each other.
const LOCK = ".eval-output/sim.lock";
mkdirSync(".eval-output", { recursive: true });
if (existsSync(LOCK)) {
  const pid = Number(readFileSync(LOCK, "utf8"));
  let alive = false;
  try {
    process.kill(pid, 0);
    alive = true;
  } catch {}
  if (alive && pid !== process.pid) {
    console.error(`Another simulator run (pid ${pid}) is using the database. Wait for it, or stop it, then try again.`);
    process.exit(3);
  }
}
writeFileSync(LOCK, String(process.pid));
process.on("exit", () => rmSync(LOCK, { force: true }));

const { db } = await import("../src/lib/db");
const { runScenario } = await import("./simulator");
const { SCENARIOS } = await import("./scenarios");

const which = arg("scenario");
const live = arg("live") === "true";
const slug = arg("business");
const days = arg("days") ? Number(arg("days")) : null;
const list = which && which !== "all" ? SCENARIOS.filter((s) => s.name === which) : SCENARIOS;
if (list.length === 0) {
  console.error(`Unknown scenario ${which}. Try: ${SCENARIOS.map((s) => s.name).join(", ")}`);
  process.exit(2);
}
if (live && !process.env.GEMINI_API_KEY) {
  console.error("--live needs GEMINI_API_KEY.");
  process.exit(2);
}

const results = [];
for (const s of list) {
  const scenario = days ? { ...s, days } : s;
  const started = Date.now();
  console.log(`\n▶ ${s.name}: ${s.description}`);
  const r = await runScenario(scenario, { live, slug: slug ?? undefined, seed: 1234, log: args.includes("--verbose") ? (l) => console.log(`  ${l}`) : undefined });
  results.push(r);
  for (const c of r.checks) console.log(`  ${c.pass ? "✓" : "✕"} ${c.name}${c.detail ? ` (${c.detail})` : ""}`);
  console.log(`  ${r.passed ? "PASS" : "FAIL"} in ${((Date.now() - started) / 1000).toFixed(0)}s · ${JSON.stringify(r.summary)}`);
  await db.simRun.create({ data: { scenario: s.name, businessId: r.businessId, passed: r.passed, checks: r.checks, timeline: r.timeline, summary: r.summary as object } });
}

mkdirSync(".eval-output", { recursive: true });
writeFileSync(".eval-output/sim.json", JSON.stringify({ at: new Date().toISOString(), live, results: results.map((r) => ({ scenario: r.scenario, passed: r.passed, checks: r.checks, summary: r.summary, timeline: r.timeline })) }, null, 2));
const failed = results.filter((r) => !r.passed);
console.log(`\n${results.length - failed.length} of ${results.length} scenarios passed.`);
await db.$disconnect();
process.exit(failed.length ? 1 : 0);
