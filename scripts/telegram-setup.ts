/**
 * Points the bot's webhook at this deployment and sets the command menus.
 *   APP_URL=https://your-app.vercel.app npm run telegram:setup
 */
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
config({ quiet: true });

const token = process.env.TELEGRAM_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
if (!token || !secret || !appUrl) {
  console.error("Set TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and APP_URL first.");
  process.exit(1);
}
if (!appUrl.startsWith("https://")) {
  console.error(`Telegram needs an https webhook URL; APP_URL is ${appUrl}. For local testing use a tunnel (e.g. cloudflared).`);
  process.exit(1);
}

async function call(method: string, params: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(params),
  });
  const body = (await res.json()) as { ok: boolean; result?: unknown; description?: string };
  if (!body.ok) throw new Error(`${method}: ${body.description}`);
  return body.result;
}

const me = (await call("getMe", {})) as { username: string };
console.log(`Bot: @${me.username}`);
if (process.env.TELEGRAM_BOT_USERNAME && process.env.TELEGRAM_BOT_USERNAME.replace(/^@/, "") !== me.username) {
  console.warn(`TELEGRAM_BOT_USERNAME is ${process.env.TELEGRAM_BOT_USERNAME}, but the token belongs to @${me.username}. Fix the env var.`);
}

await call("setWebhook", {
  url: `${appUrl}/api/telegram/webhook`,
  secret_token: secret,
  allowed_updates: ["message", "callback_query", "my_chat_member"],
  max_connections: 40,
});
console.log(`Webhook: ${appUrl}/api/telegram/webhook`);

await call("setMyCommands", {
  scope: { type: "all_private_chats" },
  commands: [
    { command: "card", description: "Your loyalty card" },
    { command: "mydata", description: "See what the café keeps about you" },
    { command: "stop", description: "Stop receiving offers" },
    { command: "delete", description: "Delete your data" },
    { command: "lang", description: "English / አማርኛ" },
    { command: "help", description: "What I can do" },
  ],
});
console.log("Commands set.");
console.log(await call("getWebhookInfo", {}));
