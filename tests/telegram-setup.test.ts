import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ensureTelegramWebhook, ALLOWED_UPDATES } from "@/lib/telegram/setup";
import { hasDb, resetDb, tgRecorder } from "./helpers";

const saved = { token: process.env.TELEGRAM_BOT_TOKEN, secret: process.env.TELEGRAM_WEBHOOK_SECRET, app: process.env.APP_URL, sandbox: process.env.TELEGRAM_SANDBOX };

describe.skipIf(!hasDb)("The deployment keeps its own Telegram webhook registered", () => {
  beforeEach(async () => {
    await resetDb();
    tgRecorder().clear();
    process.env.TELEGRAM_BOT_TOKEN = "123:test";
    process.env.TELEGRAM_WEBHOOK_SECRET = "a-webhook-secret-of-enough-length";
    process.env.APP_URL = "https://buna.example.com";
    delete process.env.TELEGRAM_SANDBOX;
  });
  afterEach(() => {
    for (const [k, v] of [["TELEGRAM_BOT_TOKEN", saved.token], ["TELEGRAM_WEBHOOK_SECRET", saved.secret], ["APP_URL", saved.app], ["TELEGRAM_SANDBOX", saved.sandbox]] as const) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  const methods = () => tgRecorder().calls.map((c) => c.method);

  it("registers the webhook with the server's secret and the command menu, then leaves it alone", async () => {
    const now = new Date("2027-01-04T06:00:00Z");
    expect(await ensureTelegramWebhook({ now })).toBe("set");
    const set = tgRecorder().calls.find((c) => c.method === "setWebhook")!;
    expect(set.params).toMatchObject({ url: "https://buna.example.com/api/telegram/webhook", secret_token: "a-webhook-secret-of-enough-length", allowed_updates: ALLOWED_UPDATES });
    expect(methods()).toContain("setMyCommands");
    tgRecorder().clear();
    expect(await ensureTelegramWebhook({ now: new Date(now.getTime() + 5 * 60_000) })).toBe("ok");
    expect(methods()).toEqual([]); // nothing sent on an ordinary tick
  });

  it("registers again when the secret changes, and when Telegram points somewhere else", async () => {
    const now = new Date("2027-01-04T06:00:00Z");
    await ensureTelegramWebhook({ now });
    process.env.TELEGRAM_WEBHOOK_SECRET = "a-rotated-webhook-secret-of-length";
    tgRecorder().clear();
    expect(await ensureTelegramWebhook({ now })).toBe("set");
    // Six hours later it asks Telegram; the recorder reports no URL, so it is set again.
    tgRecorder().clear();
    expect(await ensureTelegramWebhook({ now: new Date(now.getTime() + 7 * 3_600_000) })).toBe("set");
    expect(methods()).toEqual(["getWebhookInfo", "setWebhook", "setMyCommands"]);
  });

  it("does nothing without a bot, in the sandbox, or without an https address", async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect(await ensureTelegramWebhook()).toBe("skipped");
    process.env.TELEGRAM_BOT_TOKEN = "123:test";
    process.env.APP_URL = "http://localhost:3000";
    expect(await ensureTelegramWebhook()).toBe("skipped");
    process.env.APP_URL = "https://buna.example.com";
    process.env.TELEGRAM_SANDBOX = "1";
    expect(await ensureTelegramWebhook()).toBe("skipped");
    expect(methods()).toEqual([]);
    expect(await db.heartbeat.count()).toBe(0);
  });
});
