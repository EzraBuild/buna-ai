import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { TelegramError, type TelegramTransport } from "@/lib/telegram/api";
import { postImagePath } from "@/lib/content/image-url";

/**
 * Telegram sandbox: a stand-in transport for local development and demos when no bot token is
 * set (TELEGRAM_SANDBOX=1). Everything the bot sends is stored and shown on the dashboard's
 * Sandbox screen; the router, jobs and policy gate are exactly the same as with real Telegram.
 */

export const SANDBOX_CHANNEL_ID = "-1009999";
export const SANDBOX_PERSONAS = {
  owner: { id: 90_000_001, name: "Owner (sandbox)" },
  staff: { id: 90_000_002, name: "Hanna (staff, sandbox)" },
  customer: { id: 90_000_003, name: "Selam (customer, sandbox)" },
} as const;

let seq = 0;
const nextId = () => (Date.now() % 1_000_000_000) * 10 + (seq++ % 10);

export function isSandbox(): boolean {
  return process.env.TELEGRAM_SANDBOX === "1";
}

export class SandboxTransport implements TelegramTransport {
  async call<T>(method: string, params: Record<string, unknown>, file?: { field: string; data: Uint8Array; filename: string; mime: string }): Promise<T> {
    const chatId = params.chat_id !== undefined ? String(params.chat_id) : "";
    switch (method) {
      case "sendMessage":
      case "sendPhoto":
      case "sendDocument": {
        if (chatId === "-1" || chatId === "0") throw new TelegramError(method, 400, "Bad Request: chat not found");
        const messageId = nextId();
        let photoUrl: string | null = null;
        let photoData: string | null = null;
        if (method === "sendPhoto") {
          if (typeof params.photo === "string") photoUrl = params.photo;
          else if (file) {
            const m = /^([a-z0-9]{20,40})\.png$/i.exec(file.filename);
            if (m) photoUrl = postImagePath(m[1], "png");
            else photoData = Buffer.from(file.data).toString("base64");
          }
        }
        await db.sandboxMessage.create({
          data: {
            chatId,
            direction: "out",
            messageId,
            text: method === "sendDocument" ? `${String(params.caption ?? "")}\n📎 ${file?.filename ?? "file"}`.trim() : String(params.text ?? params.caption ?? ""),
            keyboard: (params.reply_markup ?? undefined) as Prisma.InputJsonValue | undefined,
            photoUrl,
            photoData,
          },
        });
        return { message_id: messageId, chat: { id: chatId } } as T;
      }
      case "editMessageReplyMarkup":
        await db.sandboxMessage.updateMany({ where: { chatId, messageId: Number(params.message_id) }, data: { keyboard: (params.reply_markup as Prisma.InputJsonValue) ?? Prisma.DbNull } });
        return true as T;
      case "editMessageText":
        await db.sandboxMessage.updateMany({ where: { chatId, messageId: Number(params.message_id) }, data: { text: String(params.text ?? ""), keyboard: (params.reply_markup as Prisma.InputJsonValue) ?? Prisma.DbNull } });
        return true as T;
      case "getChatMemberCount":
        return 640 as T;
      case "getMe":
        return { id: 1, is_bot: true, username: process.env.TELEGRAM_BOT_USERNAME ?? "buna_sandbox_bot" } as T;
      case "getFile":
        throw new TelegramError(method, 400, "Files aren't available in the Telegram sandbox");
      default:
        return true as T; // answerCallbackQuery, setMyCommands, setWebhook...
    }
  }
}

export async function recordInbound(chatId: string, fromName: string, text: string): Promise<void> {
  await db.sandboxMessage.create({ data: { chatId, direction: "in", messageId: nextId(), fromName, text } });
}
