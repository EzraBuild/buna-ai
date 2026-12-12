/**
 * Reset the demo café to its seeded state, so a simulated month can be played into it:
 *   npm run demo:month     (reset, then the steady scenario into demo-cafe on the main database)
 * Refuses to touch a non-local database unless --yes is passed.
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });

const url = process.env.DATABASE_URL ?? "";
if (!/localhost|127\.0\.0\.1/.test(url) && !process.argv.includes("--yes")) {
  console.error("DATABASE_URL is not local. Re-run with --yes if you really mean to reset the demo café there.");
  process.exit(2);
}
process.env.DATABASE_POOL_MAX ||= "1";
const { db } = await import("../src/lib/db");
const { DEMO_CAFE, createFixture, seedNationalCalendar } = await import("../prisma/fixtures");

const b = await db.business.findUnique({ where: { slug: DEMO_CAFE.slug } });
if (b) {
  // Rows that reference members are removed before the café itself.
  await db.stamp.deleteMany({ where: { businessId: b.id } });
  await db.redemption.deleteMany({ where: { businessId: b.id } });
  await db.business.delete({ where: { id: b.id } });
  console.log(`removed ${DEMO_CAFE.slug}`);
}
await seedNationalCalendar();
await createFixture(DEMO_CAFE);
console.log(`seeded ${DEMO_CAFE.slug}; next: the simulated month`);
await db.$disconnect();
