/**
 * After `npm run demo:month` on a deployed database: make the demo café a frozen showcase.
 *   DATABASE_URL=<direct url> npm run demo:freeze -- --yes
 * The simulated month used fake Telegram ids for the owner, the staff and the channel. Those are
 * unlinked so the live bot never messages them, the café's pending jobs are dropped, and it's
 * taken out of the scheduler's daily duties (setupCompletedAt is cleared: only the tick reads it).
 * Everything the month produced stays for the dashboard, and the bot, sign-in and approvals keep
 * working. Linking a real owner Telegram from Setup puts the café back on the scheduler.
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });
const { SANDBOX_PERSONAS } = await import("../src/lib/telegram/sandbox");
const url = process.env.DATABASE_URL ?? "";
if (!/localhost|127\.0\.0\.1/.test(url) && !process.argv.includes("--yes")) {
  console.error("DATABASE_URL is not local. Re-run with --yes if you mean to freeze the demo café there.");
  process.exit(2);
}
// sim/simulator.ts OWNER_TG and STAFF_TG, and the Telegram sandbox's owner, staff and customer
// (a café run through the sandbox locally and copied here carries those).
const SIM_TELEGRAM_IDS = ["7000001", "7000002", ...Object.values(SANDBOX_PERSONAS).map((p) => String(p.id))];
const { db } = await import("../src/lib/db");
const { DEMO_CAFE } = await import("../prisma/fixtures");
const b = await db.business.findUnique({ where: { slug: DEMO_CAFE.slug } });
if (!b) {
  console.error(`No ${DEMO_CAFE.slug} in this database.`);
  process.exit(1);
}
const members = await db.member.updateMany({ where: { businessId: b.id, telegramUserId: { in: SIM_TELEGRAM_IDS } }, data: { telegramUserId: null, linkedAt: null } });
const contexts = await db.chatContext.deleteMany({ where: { telegramUserId: { in: SIM_TELEGRAM_IDS } } });
const jobs = await db.job.deleteMany({ where: { businessId: b.id, status: "PENDING" } });
await db.platformAccount.updateMany({ where: { businessId: b.id, platform: "TELEGRAM" }, data: { status: "DISCONNECTED", externalId: null } }).catch(() => ({ count: 0 }));
await db.business.update({ where: { id: b.id }, data: { setupCompletedAt: null, telegramChannelId: null, telegramChannelTitle: null } });
console.log(`${DEMO_CAFE.slug} frozen: ${members.count} simulated Telegram links removed, ${contexts.count} chat states, ${jobs.count} pending jobs dropped; out of the scheduler's duties.`);
await db.$disconnect();
