/**
 * Copy one café, and everything it owns, from one database to another, replacing it there.
 * Used to put a simulated month into the deployed database: the month plays in about two minutes
 * on a local database, but takes hours over a 200 ms link, so it's played locally and copied.
 *   SOURCE_DATABASE_URL=<local> TARGET_DATABASE_URL=<deployed, direct> npx tsx scripts/copy-business.ts demo-cafe --yes
 * Then run `npm run demo:freeze -- --yes` against the target.
 */
import { readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../src/generated/prisma/client";

const slug = process.argv[2];
const SOURCE = process.env.SOURCE_DATABASE_URL ?? "";
const TARGET = process.env.TARGET_DATABASE_URL ?? "";
if (!slug || !SOURCE || !TARGET) {
  console.error("Usage: SOURCE_DATABASE_URL=… TARGET_DATABASE_URL=… npx tsx scripts/copy-business.ts <slug> --yes");
  process.exit(2);
}
if (!process.argv.includes("--yes")) {
  console.error(`This replaces ${slug} in the target database. Re-run with --yes.`);
  process.exit(2);
}

const source = new PrismaClient({ adapter: new PrismaPg({ connectionString: SOURCE, max: 1 }) });
const target = new PrismaClient({ adapter: new PrismaPg({ connectionString: TARGET, max: 4 }) });

// Parents before children (foreign keys). Jobs, alerts, the outbox and sandbox messages stay behind.
const ORDER = [
  "Member", "PlatformAccount", "MenuItem", "VoiceExample", "Note", "CalendarDay", "Goal", "Plan", "PlanTask", "Checkpoint",
  "Approval", "BoardItem", "Learning", "Campaign", "Post", "PostKit", "OfferLink", "Customer", "Code", "Redemption",
  "LoyaltyCard", "Stamp", "Feedback", "Conversation", "Message", "Booking", "Event", "Rsvp", "Arm", "Competitor",
  "CompetitorNote", "DailyStat", "AgentRun", "ActionLog", "MenuImport", "LlmUsage",
];

// Nullable JSON fields per model, from the schema: a null there must be written as DbNull.
const schema = readFileSync("prisma/schema.prisma", "utf8");
const nullableJson: Record<string, string[]> = {};
for (const m of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) nullableJson[m[1]] = [...m[2].matchAll(/^\s+(\w+)\s+Json\?/gm)].map((x) => x[1]);

type Delegate = { findMany(args: unknown): Promise<Record<string, unknown>[]>; createMany(args: unknown): Promise<{ count: number }> };
type Client = PrismaClient | Prisma.TransactionClient;
const delegate = (c: Client, model: string) => (c as unknown as Record<string, Delegate>)[model[0].toLowerCase() + model.slice(1)];

function prepare(model: string, row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  for (const f of nullableJson[model] ?? []) if (out[f] === null) out[f] = Prisma.DbNull;
  if (model === "Member") out.userId = null; // sign-in accounts are per database
  return out;
}

async function copy(tx: Client, model: string, where: Record<string, unknown>): Promise<number> {
  const rows = await delegate(source, model).findMany({ where });
  for (let i = 0; i < rows.length; i += 500) {
    await delegate(tx, model).createMany({ data: rows.slice(i, i + 500).map((r) => prepare(model, r)) });
  }
  return rows.length;
}

const b = await source.business.findUnique({ where: { slug } });
if (!b) {
  console.error(`No ${slug} in the source database.`);
  process.exit(1);
}

// Replace it in the target, all or nothing: if any write fails, the old café stays as it was.
const counts: Record<string, number> = {};
await target.$transaction(
  async (tx) => {
    // Rows that reference members go before the café itself.
    const old = await tx.business.findUnique({ where: { slug } });
    if (old) {
      await tx.stamp.deleteMany({ where: { businessId: old.id } });
      await tx.redemption.deleteMany({ where: { businessId: old.id } });
      await tx.business.delete({ where: { id: old.id } });
    }
    await delegate(tx, "Business").createMany({ data: [prepare("Business", b as unknown as Record<string, unknown>)] });
    for (const model of ORDER) counts[model] = await copy(tx, model, { businessId: b.id });
    const runIds = (await source.agentRun.findMany({ where: { businessId: b.id }, select: { id: true } })).map((r) => r.id);
    counts.AgentStep = 0;
    for (let i = 0; i < runIds.length; i += 200) counts.AgentStep += await copy(tx, "AgentStep", { runId: { in: runIds.slice(i, i + 200) } });
  },
  { maxWait: 20_000, timeout: 600_000 },
);

console.log(`Copied ${slug}:`, Object.entries(counts).filter(([, n]) => n > 0).map(([m, n]) => `${m} ${n}`).join(", "));
await source.$disconnect();
await target.$disconnect();
