import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { appUrl, env } from "@/lib/env";
import { tg } from "@/lib/telegram/api";
import { log } from "@/lib/log";

/** The bot's menu in private chats. */
export const BOT_COMMANDS = [
  { command: "card", description: "Your loyalty card" },
  { command: "mydata", description: "See what the café keeps about you" },
  { command: "stop", description: "Stop receiving offers" },
  { command: "delete", description: "Delete your data" },
  { command: "lang", description: "English / አማርኛ" },
  { command: "help", description: "What I can do" },
];
export const ALLOWED_UPDATES = ["message", "callback_query", "my_chat_member"];
const RECHECK_MS = 6 * 3_600_000;

export type WebhookState = "set" | "ok" | "skipped";

/**
 * The deployment keeps its own Telegram webhook registered, with its own secret token: the secret
 * never has to leave the server. The tick calls this on every run. It sets the webhook and the
 * command menu when the URL, the secret or the update types changed (a fingerprint in the
 * heartbeats table), and every 6 hours checks Telegram still points at this deployment.
 */
export async function ensureTelegramWebhook(opts: { force?: boolean; now?: Date } = {}): Promise<WebhookState> {
  const e = env();
  if (!e.TELEGRAM_BOT_TOKEN || !e.TELEGRAM_WEBHOOK_SECRET || process.env.TELEGRAM_SANDBOX === "1") return "skipped";
  const base = appUrl().replace(/\/$/, "");
  if (!base.startsWith("https://")) return "skipped"; // Telegram only calls https webhooks
  const url = `${base}/api/telegram/webhook`;
  const fingerprint = createHash("sha256").update(`${url}|${e.TELEGRAM_WEBHOOK_SECRET}|${ALLOWED_UPDATES.join(",")}|${JSON.stringify(BOT_COMMANDS)}`).digest("hex").slice(0, 16);
  const now = opts.now ?? new Date();
  const hb = await db.heartbeat.findUnique({ where: { name: "telegram-webhook" } });
  const same = (hb?.data as { fingerprint?: string } | null)?.fingerprint === fingerprint;
  const record = () => db.heartbeat.upsert({ where: { name: "telegram-webhook" }, create: { name: "telegram-webhook", at: now, data: { fingerprint, url } }, update: { at: now, data: { fingerprint, url } } });

  if (!opts.force && same && hb && now.getTime() - hb.at.getTime() < RECHECK_MS) return "ok";
  if (!opts.force && same) {
    const info = await tg<{ url?: string }>("getWebhookInfo", {});
    if (info.url === url) {
      await record();
      return "ok";
    }
  }
  await tg("setWebhook", { url, secret_token: e.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ALLOWED_UPDATES, max_connections: 40 });
  await tg("setMyCommands", { scope: { type: "all_private_chats" }, commands: BOT_COMMANDS });
  await record();
  log.info("telegram.webhook_set", { url });
  return "set";
}
