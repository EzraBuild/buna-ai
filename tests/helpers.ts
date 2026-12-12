import { db } from "@/lib/db";
import { createBusiness } from "@/lib/business";
import { getTelegramTransport, RecordingTransport } from "@/lib/telegram/api";
import { randomToken } from "@/lib/crypto";
import type { Business } from "@/generated/prisma/client";

export const hasDb = Boolean(process.env.TEST_DATABASE_URL);

/** Wipe every table (fast, keeps the schema). */
export async function resetDb(): Promise<void> {
  const rows = await db.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (rows.length === 0) return;
  await db.$executeRawUnsafe(`TRUNCATE ${rows.map((r) => `"${r.tablename}"`).join(", ")} CASCADE`);
}

export function tgRecorder(): RecordingTransport {
  const t = getTelegramTransport();
  if (!(t instanceof RecordingTransport)) throw new Error("Tests must use the recording transport");
  return t;
}

export async function makeCafe(opts: { name?: string; clockOffsetMinutes?: number } = {}): Promise<Business> {
  const b = await createBusiness({ name: opts.name ?? "Test Café", ownerName: "Owner" });
  const owner = await db.member.findFirstOrThrow({ where: { businessId: b.id, role: "OWNER" } });
  await db.member.update({ where: { id: owner.id }, data: { telegramUserId: "1001", linkedAt: new Date() } });
  await db.member.create({ data: { businessId: b.id, role: "STAFF", name: "Hanna", telegramUserId: "2001", linkToken: randomToken(), linkedAt: new Date() } });
  await db.menuItem.createMany({
    data: [
      { businessId: b.id, name: "Macchiato", category: "coffee", priceCents: 6000, costFloorCents: 2500, fastingFriendly: false },
      { businessId: b.id, name: "Shiro", category: "lunch", priceCents: 22000, costFloorCents: 12000, fastingFriendly: true },
      { businessId: b.id, name: "Sambusa", category: "snack", priceCents: 5000, costFloorCents: 2000, fastingFriendly: true },
      { businessId: b.id, name: "Avocado juice", category: "juice", priceCents: 12000, costFloorCents: 7000, fastingFriendly: true },
      { businessId: b.id, name: "Injera firfir", category: "breakfast", priceCents: 20000, costFloorCents: 15000, fastingFriendly: false, neverDiscount: true },
    ],
  });
  if (opts.clockOffsetMinutes) await db.business.update({ where: { id: b.id }, data: { clockOffsetMinutes: opts.clockOffsetMinutes } });
  return db.business.findUniqueOrThrow({ where: { id: b.id } });
}
