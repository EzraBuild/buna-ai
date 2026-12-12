import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { sendMessage } from "@/lib/telegram/api";
import { Prisma } from "@/generated/prisma/client";

/**
 * Nothing fails silently: every failure reaches the owner with a next step,
 * or the developer as an alert. This is the developer side.
 */
export async function alertDeveloper(input: {
  kind: string;
  message: string;
  severity?: "info" | "warning" | "critical";
  businessId?: string | null;
  data?: unknown;
  dedupeKey?: string;
}): Promise<void> {
  const severity = input.severity ?? "warning";
  let alertId: string | null = null;
  try {
    if (input.dedupeKey) {
      const existing = await db.alert.findUnique({ where: { dedupeKey: input.dedupeKey } });
      if (existing) return;
    }
    const alert = await db.alert.create({
      data: {
        kind: input.kind,
        message: input.message,
        severity,
        businessId: input.businessId ?? null,
        data: (input.data ?? undefined) as Prisma.InputJsonValue | undefined,
        dedupeKey: input.dedupeKey,
      },
    });
    alertId = alert.id;
  } catch (e) {
    // Unique violation on dedupeKey means another worker already raised it.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return;
    console.error("[alert] could not store alert", e);
  }

  const chatId = env().DEV_ALERT_CHAT_ID;
  const text = `⚠️ Buna ${severity}: ${input.kind}\n${input.message}`;
  if (!chatId) {
    console.error(`[alert] ${text}`);
    return;
  }
  try {
    await sendMessage(chatId, text);
    if (alertId) await db.alert.update({ where: { id: alertId }, data: { sentAt: new Date() } });
  } catch (e) {
    console.error("[alert] could not send to developer chat", text, e);
  }
}
