import { db } from "@/lib/db";
import { Prisma, type Business } from "@/generated/prisma/client";

/** The café a Telegram user talks to when they haven't come from a link. */
export async function defaultBusiness(): Promise<Business | null> {
  const slug = process.env.DEFAULT_BUSINESS_SLUG;
  if (slug) {
    const b = await db.business.findUnique({ where: { slug } });
    if (b) return b;
  }
  return (
    (await db.business.findFirst({ where: { isDemo: true }, orderBy: { createdAt: "asc" } })) ??
    (await db.business.findFirst({ orderBy: { createdAt: "asc" } }))
  );
}

export async function setChatContext(telegramUserId: string, businessId: string, mode: "customer" | "owner" | "staff") {
  await db.chatContext.upsert({
    where: { telegramUserId },
    create: { telegramUserId, businessId, mode },
    update: { businessId, mode, flow: Prisma.DbNull },
  });
}

export async function setFlow(telegramUserId: string, flow: Record<string, unknown> | null) {
  await db.chatContext.updateMany({
    where: { telegramUserId },
    data: { flow: flow === null ? Prisma.DbNull : (flow as Prisma.InputJsonValue) },
  });
}

export async function getFlow<T = Record<string, unknown>>(telegramUserId: string): Promise<T | null> {
  const ctx = await db.chatContext.findUnique({ where: { telegramUserId } });
  return (ctx?.flow as T | null) ?? null;
}
