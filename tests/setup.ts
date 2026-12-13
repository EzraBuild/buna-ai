import { config } from "dotenv";
import { randomBytes } from "node:crypto";
import { afterAll } from "vitest";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

// Tests never touch the dev database or real services.
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
// Local `prisma dev` (PGlite) serialises transactions; real Postgres in CI tests true concurrency.
if (/localhost:5\d{4}/.test(process.env.DATABASE_URL ?? "") && !process.env.CI) process.env.DATABASE_POOL_MAX ||= "1";
process.env.TOKEN_ENCRYPTION_KEY ||= randomBytes(32).toString("base64");
process.env.BETTER_AUTH_SECRET ||= "test-only-secret-for-signing-links-xxxxxxxx";
process.env.TELEGRAM_BOT_USERNAME = "buna_test_bot";
process.env.TELEGRAM_WEBHOOK_SECRET = "test-webhook-secret";
process.env.TICK_SECRET = "test-tick-secret";
process.env.DEV_ALERT_CHAT_ID = "";
process.env.RATING_DELAY_MINUTES = "0";
process.env.GEMINI_API_KEY = "";
process.env.LOG_LEVEL = "warn"; // tests that check logs capture them at info

const { setTelegramTransport, RecordingTransport } = await import("@/lib/telegram/api");
setTelegramTransport(new RecordingTransport());

afterAll(async () => {
  const g = globalThis as unknown as { prisma?: { $disconnect(): Promise<void> } };
  await g.prisma?.$disconnect();
});
