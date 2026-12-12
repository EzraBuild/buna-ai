/**
 * Seed: the national holiday and fasting table, the demo café used in the live demo,
 * and two more demo businesses used by the evals. Safe to run more than once.
 *   npm run db:seed
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });

const { db } = await import("../src/lib/db");
const { FIXTURES, createFixture, seedNationalCalendar } = await import("./fixtures");

console.log(`calendar: ${await seedNationalCalendar()} entries for 2026-2028`);
for (const spec of FIXTURES) {
  const { created } = await createFixture(spec);
  console.log(`${spec.slug}: ${created ? `created (${spec.menu.length} menu items)` : "already there, brought up to date"}`);
}
await db.$disconnect();
console.log("seed done");
