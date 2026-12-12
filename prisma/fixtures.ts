/**
 * The three demo businesses: the demo café used in the live demo, plus a juice bar and an
 * Amharic-speaking restaurant used by the evals. Shared by the seed script and the evals.
 */
import { db } from "../src/lib/db";
import { createBusiness } from "../src/lib/business";
import { randomToken } from "../src/lib/crypto";
import type { Business } from "../src/generated/prisma/client";

export type FixtureItem = { name: string; nameAm?: string; category: string; price: number; floor: number; fasting?: boolean; neverDiscount?: boolean; pinned?: boolean };
export type FixtureSpec = {
  slug: string;
  name: string;
  ownerName: string;
  language?: "en" | "am";
  address: string;
  reviewLink?: string;
  avgSpendBirr: number;
  menu: FixtureItem[];
  voice: string[];
  rules?: string[];
  staff?: string[];
  isDemo?: boolean;
};

export const DEMO_CAFE: FixtureSpec = {
  slug: "demo-cafe",
  name: "Demo Café",
  ownerName: "Ezra",
  isDemo: true,
  address: "Bole Road, near Edna Mall, Addis Ababa",
  reviewLink: "https://maps.google.com/?cid=0",
  avgSpendBirr: 180,
  staff: ["Hanna"],
  rules: ["Never discount injera firfir.", "We close at 8 pm on Sundays."],
  menu: [
    { name: "Macchiato", nameAm: "ማኪያቶ", category: "coffee", price: 60, floor: 25, pinned: true },
    { name: "Espresso", nameAm: "ኤስፕሬሶ", category: "coffee", price: 50, floor: 20, fasting: true },
    { name: "Buna (traditional coffee)", nameAm: "ቡና", category: "coffee", price: 40, floor: 15, fasting: true },
    { name: "Cappuccino", nameAm: "ካፑቺኖ", category: "coffee", price: 90, floor: 40 },
    { name: "Tea", nameAm: "ሻይ", category: "tea", price: 30, floor: 10, fasting: true },
    { name: "Avocado juice", nameAm: "የአቮካዶ ጭማቂ", category: "juice", price: 120, floor: 60, fasting: true },
    { name: "Spris (layered juice)", nameAm: "እስፕሪስ", category: "juice", price: 130, floor: 65, fasting: true },
    { name: "Lentil sambusa", nameAm: "የምስር ሳምቡሳ", category: "snack", price: 50, floor: 20, fasting: true },
    { name: "Croissant", nameAm: "ክሮሳንት", category: "pastry", price: 80, floor: 40 },
    { name: "Chocolate cake", nameAm: "የቸኮሌት ኬክ", category: "dessert", price: 120, floor: 55 },
    { name: "Shiro", nameAm: "ሽሮ", category: "lunch", price: 220, floor: 120, fasting: true },
    { name: "Beyaynetu (fasting platter)", nameAm: "በያይነቱ", category: "lunch", price: 280, floor: 160, fasting: true },
    { name: "Injera firfir", nameAm: "እንጀራ ፍርፍር", category: "breakfast", price: 200, floor: 150, neverDiscount: true },
    { name: "Chechebsa", nameAm: "ጨጨብሳ", category: "breakfast", price: 180, floor: 90 },
    { name: "Ful", nameAm: "ፉል", category: "breakfast", price: 160, floor: 80, fasting: true },
  ],
  voice: [
    "Your afternoon macchiato is waiting ☕ Come sit with us on Bole Road.",
    "Fresh lentil sambusa out of the kitchen right now. Perfect with a buna.",
    "Fasting Wednesday? Our beyaynetu has you covered, full and colourful.",
    "ዛሬ ከሰዓት በኋላ ይምጡ፣ ማኪያቶ እና ሳምቡሳ እየጠበቁዎት ነው!",
  ],
};

export const SHEGER_JUICE: FixtureSpec = {
  slug: "sheger-juice",
  name: "Sheger Juice House",
  ownerName: "Meron",
  address: "Piassa, Addis Ababa",
  avgSpendBirr: 140,
  menu: [
    { name: "Avocado juice", category: "juice", price: 110, floor: 55, fasting: true },
    { name: "Mango juice", category: "juice", price: 100, floor: 50, fasting: true },
    { name: "Papaya juice", category: "juice", price: 90, floor: 45, fasting: true },
    { name: "Spris", category: "juice", price: 120, floor: 60, fasting: true },
    { name: "Fruit salad", category: "dessert", price: 130, floor: 70, fasting: true },
    { name: "Yogurt smoothie", category: "juice", price: 140, floor: 70 },
    { name: "Egg sandwich", category: "snack", price: 120, floor: 60 },
  ],
  voice: ["Beat the Piassa heat with a cold spris 🥭🥑", "Fresh mango, pressed in front of you. Nothing added."],
};

export const ABYSSINIA_KITCHEN: FixtureSpec = {
  slug: "abyssinia-kitchen",
  name: "Abyssinia Kitchen",
  ownerName: "Tsehay",
  language: "am",
  address: "Kazanchis, Addis Ababa",
  avgSpendBirr: 320,
  rules: ["Kitfo is never discounted."],
  menu: [
    { name: "Kitfo", nameAm: "ክትፎ", category: "lunch", price: 450, floor: 330, neverDiscount: true },
    { name: "Doro wat", nameAm: "ዶሮ ወጥ", category: "dinner", price: 520, floor: 350 },
    { name: "Shiro", nameAm: "ሽሮ", category: "lunch", price: 200, floor: 100, fasting: true },
    { name: "Misir wat", nameAm: "ምስር ወጥ", category: "lunch", price: 210, floor: 105, fasting: true },
    { name: "Beyaynetu", nameAm: "በያይነቱ", category: "lunch", price: 260, floor: 150, fasting: true },
    { name: "Tibs", nameAm: "ጥብስ", category: "dinner", price: 480, floor: 320 },
    { name: "Tej (honey wine)", nameAm: "ጠጅ", category: "other", price: 150, floor: 70, fasting: true },
    { name: "Buna", nameAm: "ቡና", category: "coffee", price: 40, floor: 15, fasting: true },
  ],
  voice: ["የጾም በያይነቱ በየቀኑ! ቃዛንቺስ ላይ ይጠብቁን።", "ቅዳሜ ማታ ከቤተሰብዎ ጋር ዶሮ ወጥ ይብሉ።"],
};

export const FIXTURES = [DEMO_CAFE, SHEGER_JUICE, ABYSSINIA_KITCHEN];

/**
 * Create a fixture business, or bring an existing one up to date. Idempotent: every row is
 * matched by its natural key (slug, item name, text, staff name) and updated or created, so
 * running the seed twice changes nothing, and a run that crashed halfway is completed by the next.
 */
export async function createFixture(spec: FixtureSpec, opts: { slug?: string; isDemo?: boolean } = {}): Promise<{ business: Business; created: boolean }> {
  const slug = opts.slug ?? spec.slug;
  let b = await db.business.findUnique({ where: { slug } });
  const created = !b;
  if (!b) b = await createBusiness({ name: spec.name, ownerName: spec.ownerName, language: spec.language ?? "en", isDemo: opts.isDemo ?? spec.isDemo, slug });
  const businessId = b.id;
  await db.$transaction(async (tx) => {
    await tx.business.update({ where: { id: businessId }, data: { address: spec.address, reviewLink: spec.reviewLink ?? null, avgSpendCents: spec.avgSpendBirr * 100 } });
    for (const m of spec.menu) {
      const data = { nameAm: m.nameAm ?? null, category: m.category, priceCents: m.price * 100, costFloorCents: m.floor * 100, fastingFriendly: m.fasting ?? false, neverDiscount: m.neverDiscount ?? false, pinned: m.pinned ?? false };
      const existing = await tx.menuItem.findFirst({ where: { businessId, name: m.name } });
      if (existing) await tx.menuItem.update({ where: { id: existing.id }, data });
      else await tx.menuItem.create({ data: { businessId, name: m.name, ...data } });
    }
    for (const text of spec.voice) {
      if (!(await tx.voiceExample.findFirst({ where: { businessId, text } }))) {
        await tx.voiceExample.create({ data: { businessId, text, language: /[\u1200-\u137F]/.test(text) ? "am" : "en", source: "PASTE" } });
      }
    }
    for (const rule of spec.rules ?? []) {
      if (!(await tx.note.findFirst({ where: { businessId, kind: "RULE", text: rule } }))) await tx.note.create({ data: { businessId, kind: "RULE", text: rule } });
    }
    for (const name of spec.staff ?? []) {
      if (!(await tx.member.findFirst({ where: { businessId, role: "STAFF", name } }))) await tx.member.create({ data: { businessId, role: "STAFF", name, linkToken: randomToken() } });
    }
    // Dozens of round trips: against a remote database (Neon in Frankfurt, from Addis) that takes
    // longer than Prisma's 5 s default.
  }, { maxWait: 20_000, timeout: 120_000 });
  return { business: await db.business.findUniqueOrThrow({ where: { id: businessId } }), created };
}

export async function seedNationalCalendar(): Promise<number> {
  const { calendarForYear } = await import("../src/lib/calendar/ethiopian");
  const entries = [2026, 2027, 2028].flatMap(calendarForYear);
  // The national table is derived, not edited: replace it in one transaction (never half-written).
  await db.$transaction(
    async (tx) => {
      await tx.calendarDay.deleteMany({ where: { businessId: null } });
      await tx.calendarDay.createMany({ data: entries.map((e) => ({ businessId: null, date: new Date(`${e.date}T00:00:00.000Z`), kind: e.kind, name: e.name, nameAm: e.nameAm, notes: e.notes ?? null })) });
    },
    // About 850 rows: more than Prisma's 5 s default on a slow or remote database.
    { maxWait: 20_000, timeout: 120_000 },
  );
  return entries.length;
}
