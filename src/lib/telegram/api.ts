import { classifyHttp, safeFetch, withRetry } from "@/lib/http";
import { callPlatform } from "@/lib/platforms/guard";
import { pacer } from "@/lib/telegram/pacer";
import { AmbiguousCallError } from "@/lib/outbox-errors";
import { requireEnv } from "@/lib/env";

/**
 * Raw Telegram Bot API client (Bot API 10.x). All calls go through a transport so tests
 * and the simulator capture messages instead of sending them.
 */

export type InlineButton =
  | { text: string; callback_data: string; style?: "danger" | "success" | "primary" }
  | { text: string; url: string };
export type InlineKeyboard = { inline_keyboard: InlineButton[][] };

export class TelegramError extends Error {
  constructor(
    public readonly method: string,
    public readonly code: number,
    public readonly description: string,
    public readonly retryAfter?: number,
  ) {
    super(`Telegram ${method} failed (${code}): ${description}`);
    this.name = "TelegramError";
  }
  /** The user blocked the bot or deleted their account: stop messaging them. */
  get isBlocked(): boolean {
    return this.code === 403;
  }
  get isRateLimited(): boolean {
    return this.code === 429;
  }
  /** Telegram's side, not ours: worth retrying (with care for sends) and counted by the breaker. */
  get isTransient(): boolean {
    return this.code === 429 || this.code >= 500;
  }
}

/** Methods that create something: never retried after a timeout or 5xx (it may have gone out). */
const CREATES = /^(send(?!ChatAction)|copy|forward)/;

export interface TelegramTransport {
  call<T = unknown>(method: string, params: Record<string, unknown>, file?: { field: string; data: Uint8Array; filename: string; mime: string }): Promise<T>;
}

class HttpTransport implements TelegramTransport {
  /**
   * Paced (pacer.ts), guarded by the Telegram circuit breaker, and retried only when safe: any
   * method on a 429 after its retry_after; reads and edits also on 5xx and timeouts. A send that
   * got a 5xx may have been delivered, so it is reported as ambiguous and the outbox won't repeat it.
   */
  async call<T>(method: string, params: Record<string, unknown>, file?: { field: string; data: Uint8Array; filename: string; mime: string }): Promise<T> {
    const idempotent = !CREATES.test(method);
    if (!idempotent && params.chat_id !== undefined) await pacer.pace(String(params.chat_id));
    try {
      return await callPlatform("telegram", () =>
        withRetry(
          () => this.once<T>(method, params, file),
          (e) => (e instanceof TelegramError ? classifyHttp(e.code, e, idempotent, e.retryAfter !== undefined ? e.retryAfter * 1000 : null) : classifyHttp(null, e, idempotent)),
        ),
      );
    } catch (e) {
      if (!idempotent && e instanceof TelegramError && e.code >= 500) throw new AmbiguousCallError(e.message, e);
      throw e;
    }
  }

  private async once<T>(method: string, params: Record<string, unknown>, file?: { field: string; data: Uint8Array; filename: string; mime: string }): Promise<T> {
    const token = requireEnv("TELEGRAM_BOT_TOKEN", "Telegram");
    const url = `https://api.telegram.org/bot${token}/${method}`;
    let res: Response;
    if (file) {
      const form = new FormData();
      for (const [k, v] of Object.entries(params)) {
        if (v === undefined) continue;
        form.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
      }
      form.append(file.field, new Blob([new Uint8Array(file.data)], { type: file.mime }), file.filename);
      res = await safeFetch(url, { method: "POST", body: form, timeoutMs: 20_000 });
    } else {
      res = await safeFetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(params),
        timeoutMs: 15_000,
      });
    }
    const body = (await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }))) as {
      ok: boolean;
      result?: T;
      error_code?: number;
      description?: string;
      parameters?: { retry_after?: number };
    };
    if (!body.ok) {
      throw new TelegramError(method, body.error_code ?? res.status, body.description ?? "unknown error", body.parameters?.retry_after);
    }
    return body.result as T;
  }
}

/** The real Bot API transport (tests use it with a stubbed fetch). */
export function httpTransport(): TelegramTransport {
  return new HttpTransport();
}

/** Records every call; used by tests and the simulator. */
export class RecordingTransport implements TelegramTransport {
  calls: { method: string; params: Record<string, unknown>; hasFile: boolean }[] = [];
  private nextMessageId = 1000;
  failFor: ((method: string, params: Record<string, unknown>) => TelegramError | null) | null = null;
  async call<T>(method: string, params: Record<string, unknown>, file?: { field: string }): Promise<T> {
    const failure = this.failFor?.(method, params);
    if (failure) throw failure;
    this.calls.push({ method, params, hasFile: Boolean(file) });
    if (method.startsWith("send")) return { message_id: this.nextMessageId++, chat: { id: params.chat_id } } as T;
    if (method === "getMe") return { id: 1, username: "buna_test_bot", is_bot: true } as T;
    return true as T;
  }
  textsTo(chatId: string | number): string[] {
    return this.calls
      .filter((c) => String(c.params.chat_id) === String(chatId) && c.method !== "sendChatAction")
      .map((c) => String(c.params.text ?? c.params.caption ?? ""));
  }
  clear() {
    this.calls = [];
  }
}

function defaultTransport(): TelegramTransport {
  if (process.env.TELEGRAM_SANDBOX === "1") {
    // Loaded lazily so the real HTTP path never imports the database for transport.
    return new LazySandbox();
  }
  return new HttpTransport();
}

class LazySandbox implements TelegramTransport {
  private inner: TelegramTransport | null = null;
  async call<T>(method: string, params: Record<string, unknown>, file?: { field: string; data: Uint8Array; filename: string; mime: string }): Promise<T> {
    if (!this.inner) this.inner = new (await import("@/lib/telegram/sandbox")).SandboxTransport();
    return this.inner.call<T>(method, params, file);
  }
}

let transport: TelegramTransport = defaultTransport();

export function setTelegramTransport(t: TelegramTransport): void {
  transport = t;
}
export function resetTelegramTransport(): void {
  transport = defaultTransport();
}
export function getTelegramTransport(): TelegramTransport {
  return transport;
}

export async function tg<T = unknown>(method: string, params: Record<string, unknown>): Promise<T> {
  return transport.call<T>(method, params);
}

type SentMessage = { message_id: number; chat: { id: number | string } };

const TEXT_LIMIT = 4096;
export const CAPTION_LIMIT = 1024;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * Inside a job (or the processing of an update), every send goes through the outbox under a
 * deterministic key: the job id plus a fingerprint of the chat and content, plus how many times
 * that same content was sent in this execution. A retried job finds the message already SENT and
 * gets the stored result back, so nothing is sent twice. Outside a job (a dashboard click) the
 * send goes straight out.
 */
async function viaOutbox(method: string, chatId: string | number, fingerprintSource: string, send: () => Promise<SentMessage>): Promise<SentMessage> {
  const { currentContext } = await import("@/lib/context");
  const ctx = currentContext();
  if (!ctx?.sends || !ctx.jobId) return send();
  const { createHash } = await import("node:crypto");
  const fp = createHash("sha256").update(`${method}|${chatId}|${fingerprintSource}`).digest("hex").slice(0, 20);
  const n = (ctx.sends.get(fp) ?? 0) + 1;
  ctx.sends.set(fp, n);
  const { once } = await import("@/lib/outbox");
  const res = await once(`tg:job:${ctx.jobId}:${fp}:${n}`, { businessId: ctx.businessId ?? null, kind: "telegram.send", target: String(chatId) }, async () => {
    const m = await send();
    return { externalId: String(m.message_id), result: { message_id: m.message_id, chat: { id: m.chat?.id ?? chatId } } };
  });
  return (res.result as SentMessage | null) ?? { message_id: 0, chat: { id: chatId } };
}

/** Send without the outbox (the outbox dispatcher itself uses this). */
export async function rawSendMessage(
  chatId: string | number,
  text: string,
  opts: { keyboard?: InlineKeyboard; html?: boolean; disablePreview?: boolean; protect?: boolean } = {},
): Promise<SentMessage> {
  const body = text.length > TEXT_LIMIT ? `${text.slice(0, TEXT_LIMIT - 1)}…` : text;
  return transport.call<SentMessage>("sendMessage", {
    chat_id: chatId,
    text: body,
    parse_mode: opts.html ? "HTML" : undefined,
    reply_markup: opts.keyboard,
    link_preview_options: opts.disablePreview === false ? undefined : { is_disabled: true },
    protect_content: opts.protect,
  });
}

export async function sendMessage(
  chatId: string | number,
  text: string,
  opts: { keyboard?: InlineKeyboard; html?: boolean; disablePreview?: boolean; protect?: boolean } = {},
): Promise<SentMessage> {
  return viaOutbox("sendMessage", chatId, `${text}|${JSON.stringify(opts.keyboard ?? null)}`, () => rawSendMessage(chatId, text, opts));
}

export async function sendPhoto(
  chatId: string | number,
  photo: { url: string } | { data: Uint8Array; filename: string },
  caption: string,
  opts: { keyboard?: InlineKeyboard; html?: boolean } = {},
): Promise<SentMessage> {
  if (caption.length > CAPTION_LIMIT) {
    // Never truncate a caption silently: it might cut a price. Callers must fit the limit.
    throw new Error(`Caption is ${caption.length} characters; Telegram allows ${CAPTION_LIMIT}.`);
  }
  const params = {
    chat_id: chatId,
    caption,
    parse_mode: opts.html ? "HTML" : undefined,
    reply_markup: opts.keyboard,
  };
  const photoId = "url" in photo ? photo.url : `${photo.filename}:${photo.data.length}`;
  return viaOutbox("sendPhoto", chatId, `${photoId}|${caption}|${JSON.stringify(opts.keyboard ?? null)}`, () =>
    "url" in photo
      ? transport.call<SentMessage>("sendPhoto", { ...params, photo: photo.url })
      : transport.call<SentMessage>("sendPhoto", params, { field: "photo", data: photo.data, filename: photo.filename, mime: "image/png" }),
  );
}

/** A file (the /mydata export). Through the outbox inside a job, like every send. */
export async function sendDocument(chatId: string | number, file: { data: Uint8Array; filename: string; mime: string }, caption = ""): Promise<SentMessage> {
  const { createHash } = await import("node:crypto");
  const digest = createHash("sha256").update(file.data).digest("hex").slice(0, 16);
  return viaOutbox("sendDocument", chatId, `${file.filename}|${digest}|${caption}`, () =>
    transport.call<SentMessage>("sendDocument", { chat_id: chatId, caption: caption.slice(0, CAPTION_LIMIT) || undefined }, { field: "document", data: file.data, filename: file.filename, mime: file.mime }),
  );
}

/** "typing…" in the chat while a reply is being written. Best effort: never fails the update. */
export async function sendTyping(chatId: string | number): Promise<void> {
  await transport.call("sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
}

export async function editKeyboard(chatId: string | number, messageId: number | string, keyboard?: InlineKeyboard): Promise<void> {
  await transport
    .call("editMessageReplyMarkup", { chat_id: chatId, message_id: Number(messageId), reply_markup: keyboard ?? { inline_keyboard: [] } })
    .catch((e: unknown) => {
      // "message is not modified" is fine; anything else is surfaced.
      if (e instanceof TelegramError && /not modified/i.test(e.description)) return;
      throw e;
    });
}

export async function editText(chatId: string | number, messageId: number | string, text: string, keyboard?: InlineKeyboard): Promise<void> {
  await transport
    .call("editMessageText", { chat_id: chatId, message_id: Number(messageId), text, reply_markup: keyboard })
    .catch((e: unknown) => {
      if (e instanceof TelegramError && /not modified/i.test(e.description)) return;
      throw e;
    });
}

export async function answerCallback(callbackQueryId: string, text?: string, alert = false): Promise<void> {
  await transport.call("answerCallbackQuery", { callback_query_id: callbackQueryId, text, show_alert: alert });
}

export async function downloadFile(fileId: string): Promise<{ data: Uint8Array; path: string }> {
  const file = await transport.call<{ file_path?: string }>("getFile", { file_id: fileId });
  if (!file.file_path) throw new Error("Telegram returned no file path.");
  const token = requireEnv("TELEGRAM_BOT_TOKEN", "Telegram");
  const res = await safeFetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`, { timeoutMs: 20_000 });
  if (!res.ok) throw new Error(`Telegram file download failed: HTTP ${res.status}`);
  return { data: new Uint8Array(await res.arrayBuffer()), path: file.file_path };
}

export function botUsername(): string {
  return requireEnv("TELEGRAM_BOT_USERNAME", "Telegram deep links").replace(/^@/, "");
}

export function deepLink(startParam: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(startParam)) throw new Error(`Invalid Telegram start parameter: ${startParam}`);
  return `https://t.me/${botUsername()}?start=${startParam}`;
}
