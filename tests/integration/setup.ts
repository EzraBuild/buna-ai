import { config } from "dotenv";
import { randomBytes } from "node:crypto";
import { afterAll, inject } from "vitest";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

// A real Postgres with a real pool: transactions run concurrently, as in production.
process.env.DATABASE_URL = inject("integrationDbUrl");
process.env.DATABASE_POOL_MAX = "24";
process.env.LOG_LEVEL = "warn";
process.env.TOKEN_ENCRYPTION_KEY ||= randomBytes(32).toString("base64");
process.env.TELEGRAM_BOT_USERNAME = "buna_test_bot";
process.env.TELEGRAM_WEBHOOK_SECRET = "test-webhook-secret";
process.env.TICK_SECRET = "test-tick-secret";
process.env.DEV_ALERT_CHAT_ID = "";
process.env.RATING_DELAY_MINUTES = "0";
process.env.GEMINI_API_KEY = "";
process.env.TELEGRAM_SANDBOX = "";

const { setTelegramTransport, RecordingTransport } = await import("@/lib/telegram/api");
setTelegramTransport(new RecordingTransport());

afterAll(async () => {
  const g = globalThis as unknown as { prisma?: { $disconnect(): Promise<void> } };
  await g.prisma?.$disconnect();
});
