import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { classifyHttp, getJson, retryAfterMs, RetryLaterError, withRetry, type RetryPolicy } from "@/lib/http";
import { TelegramPacer, TokenBucket } from "@/lib/telegram/pacer";
import { httpTransport, setTelegramTransport } from "@/lib/telegram/api";
import { AmbiguousCallError } from "@/lib/outbox-errors";
import { callPlatform } from "@/lib/platforms/guard";
import { MetaError } from "@/lib/platforms/meta";
import { CircuitOpenError } from "@/lib/circuit";
import { encrypt } from "@/lib/crypto";
import { publishPost, setPlatformPublishers } from "@/lib/content/publish";
import { addisDate } from "@/lib/time";
import { hasDb, makeCafe, resetDb, tgRecorder } from "./helpers";

const fast = (sleeps: number[]): RetryPolicy => ({ attempts: 3, baseMs: 100, maxMs: 1000, maxInlineWaitMs: 10_000, sleep: async (ms) => void sleeps.push(ms), random: () => 0.5 });

class Status extends Error {
  constructor(public status: number, public after: number | null = null) {
    super(`HTTP ${status}`);
  }
}
const classify = (idempotent: boolean) => (e: unknown) => (e instanceof Status ? classifyHttp(e.status, e, idempotent, e.after) : classifyHttp(null, e, idempotent));
const timeout = () => Object.assign(new Error("The operation timed out."), { name: "TimeoutError" });

describe("Retries: only what's retryable, with backoff and Retry-After", () => {
  it("retries a read on 5xx and timeouts with jittered exponential backoff", async () => {
    const sleeps: number[] = [];
    let n = 0;
    const out = await withRetry(async () => {
      n++;
      if (n === 1) throw new Status(503);
      if (n === 2) throw timeout();
      return "ok";
    }, classify(true), fast(sleeps));
    expect(out).toBe("ok");
    expect(sleeps).toEqual([50, 100]); // random 0.5 × 100·2^(n−1)
  });

  it("never retries a client error, and never retries a send after a 5xx or a timeout (it may have gone out)", async () => {
    for (const [err, idempotent] of [[new Status(400), true], [new Status(403), true], [new Status(503), false], [timeout(), false]] as const) {
      let n = 0;
      await expect(withRetry(async () => { n++; throw err; }, classify(idempotent), fast([]))).rejects.toBe(err);
      expect(n).toBe(1);
    }
  });

  it("retries a 429 even for a send (it wasn't processed), waiting exactly Retry-After", async () => {
    const sleeps: number[] = [];
    let n = 0;
    await withRetry(async () => {
      if (++n === 1) throw new Status(429, 2000);
      return "sent";
    }, classify(false), fast(sleeps));
    expect(sleeps).toEqual([2000]);
  });

  it("hands a long wait to the job queue instead of holding the request", async () => {
    const err = await withRetry(async () => { throw new Status(429, 120_000); }, classify(true), fast([])).catch((e) => e);
    expect(err).toBeInstanceOf(RetryLaterError);
    expect(err.delayMs).toBe(120_000);
    const exhausted = await withRetry(async () => { throw new Status(502); }, classify(true), fast([])).catch((e) => e);
    expect(exhausted).toBeInstanceOf(RetryLaterError);
  });

  it("reads Retry-After in seconds or as a date", () => {
    expect(retryAfterMs("30")).toBe(30_000);
    expect(retryAfterMs(new Date(Date.UTC(2027, 0, 1, 0, 1)).toUTCString(), Date.UTC(2027, 0, 1))).toBe(60_000);
    expect(retryAfterMs("soon")).toBeNull();
    expect(retryAfterMs(null)).toBeNull();
  });
});

describe("Telegram's rate limits: the send queue", () => {
  it("lets a private chat burst, then paces it to one a second", async () => {
    let t = 0;
    const waits: number[] = [];
    const p = new TelegramPacer(() => t, async (ms) => { waits.push(ms); t += ms; });
    for (let i = 0; i < 5; i++) await p.pace("1001");
    expect(waits).toEqual([1000, 1000]);
  });

  it("paces a group or channel to 20 a minute, and the whole bot to about 25 a second", async () => {
    let t = 0;
    const p = new TelegramPacer(() => t, async (ms) => void (t += ms));
    for (let i = 0; i < 4; i++) await p.pace("-1001234");
    expect(t).toBe(3000);
    t = 0;
    const g = new TokenBucket(30, 25, () => t);
    const waits = Array.from({ length: 35 }, () => g.take());
    expect(waits.slice(0, 30).every((w) => w === 0)).toBe(true);
    expect(waits[30]).toBe(40);
    expect(waits[34]).toBe(200);
  });

  it("refuses to queue beyond its limit; the job waits instead", async () => {
    const p = new TelegramPacer(() => 0, async () => {}, 2_000);
    for (let i = 0; i < 5; i++) await p.pace("-100").catch(() => {});
    await expect(p.pace("-100")).rejects.toBeInstanceOf(RetryLaterError);
  });
});

describe.skipIf(!hasDb)("Outside APIs against stubbed servers", () => {
  const saved = { ...process.env };
  beforeEach(async () => {
    await resetDb();
    tgRecorder().clear();
    process.env.TELEGRAM_BOT_TOKEN = "123:test";
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setTelegramTransport(tgRecorder());
    setPlatformPublishers(null);
    process.env.TELEGRAM_BOT_TOKEN = saved.TELEGRAM_BOT_TOKEN;
    process.env.PLATFORM_SANDBOX = saved.PLATFORM_SANDBOX;
  });

  function stubFetch(responses: (() => Response | Promise<Response>)[]) {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: URL | string) => {
      urls.push(String(url));
      const next = responses.shift();
      if (!next) throw new Error("no more stubbed responses");
      return next();
    });
    return urls;
  }
  const json = (status: number, body: unknown) => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

  it("Telegram: a 429 is retried after retry_after; a send that got a 5xx is reported as ambiguous, never resent", async () => {
    const t = httpTransport();
    const urls = stubFetch([json(429, { ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 1 } }), json(200, { ok: true, result: { message_id: 7, chat: { id: 1001 } } })]);
    expect(await t.call("sendMessage", { chat_id: 1001, text: "hi" })).toMatchObject({ message_id: 7 });
    expect(urls).toHaveLength(2);

    const urls2 = stubFetch([json(502, { ok: false, error_code: 502, description: "Bad Gateway" })]);
    await expect(t.call("sendMessage", { chat_id: 1001, text: "hi" })).rejects.toBeInstanceOf(AmbiguousCallError);
    expect(urls2).toHaveLength(1);

    const urls3 = stubFetch([json(502, { ok: false, error_code: 502, description: "Bad Gateway" }), json(200, { ok: true, result: true })]);
    await t.call("editMessageReplyMarkup", { chat_id: 1001, message_id: 7 });
    expect(urls3).toHaveLength(2); // an edit is safe to repeat
  });

  it("Open-Meteo: a read retries a 503, then succeeds", async () => {
    stubFetch([json(503, {}), json(200, { daily: { time: [] } })]);
    expect(await getJson("https://api.open-meteo.com/v1/forecast", {}, { ...fast([]), sleep: async () => {} })).toEqual({ daily: { time: [] } });
  });

  it("opens a platform's circuit after repeated failures and stops calling it until the cooldown", async () => {
    let calls = 0;
    const failing = () => callPlatform("meta", async () => { calls++; throw new MetaError(2, undefined, "Service temporarily unavailable", 503); });
    for (let i = 0; i < 5; i++) await expect(failing()).rejects.toBeInstanceOf(MetaError);
    await expect(failing()).rejects.toBeInstanceOf(CircuitOpenError);
    expect(calls).toBe(5);
    // An auth error is the café's problem, not the platform's: it doesn't count.
    await db.circuitBreaker.deleteMany();
    for (let i = 0; i < 6; i++) await expect(callPlatform("meta", async () => { throw new MetaError(190, undefined, "expired", 400); })).rejects.toBeInstanceOf(MetaError);
    expect(await db.circuitBreaker.count({ where: { openUntil: { not: null } } })).toBe(0);
  });

  it("an expired Facebook token: the post becomes a kit and the owner gets a reconnect message", async () => {
    process.env.PLATFORM_SANDBOX = "";
    const b = await makeCafe();
    await db.platformAccount.create({ data: { businessId: b.id, platform: "FACEBOOK", status: "CONNECTED", externalId: "page1", displayName: "Demo Page", accessTokenEnc: encrypt("old-token"), tokenKeyVersion: 1 } });
    const post = await db.post.create({ data: { businessId: b.id, groupId: "g1", platform: "FACEBOOK", postType: "NEW_ITEM", timeSlot: "MORNING", caption: "Fresh macchiato this morning.", menuItemIds: [], scheduledAt: addisDate(2030, 1, 1, 8), status: "APPROVED" } });
    stubFetch([json(400, { error: { code: 190, error_subcode: 463, message: "Error validating access token: Session has expired" } })]);
    await expect(publishPost(b, post.id)).rejects.toThrow(/kit/);
    expect((await db.platformAccount.findFirstOrThrow({ where: { businessId: b.id, platform: "FACEBOOK" } })).status).toBe("EXPIRED");
    expect((await db.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe("KIT");
    const toOwner = tgRecorder().calls.filter((c) => String(c.params.chat_id) === "1001");
    const reconnect = toOwner.find((c) => /isn't connected any more/.test(String(c.params.text)));
    expect(reconnect).toBeTruthy();
    expect(JSON.stringify(reconnect!.params.reply_markup)).toContain("Reconnect Facebook");
  });

  it("a publish that may have happened is never repeated: the owner is asked to check", async () => {
    const b = await makeCafe();
    let calls = 0;
    setPlatformPublishers({ FACEBOOK: async () => { calls++; throw timeout(); } });
    const post = await db.post.create({ data: { businessId: b.id, groupId: "g2", platform: "FACEBOOK", postType: "NEW_ITEM", timeSlot: "MORNING", caption: "Fresh macchiato this morning.", menuItemIds: [], scheduledAt: addisDate(2030, 1, 1, 8), status: "APPROVED" } });
    await db.platformAccount.create({ data: { businessId: b.id, platform: "FACEBOOK", status: "CONNECTED", externalId: "page1" } });
    expect(await publishPost(b, post.id)).toMatchObject({ uncertain: true });
    await db.post.update({ where: { id: post.id }, data: { status: "APPROVED" } });
    await publishPost(b, post.id); // a retry finds the outbox entry UNCERTAIN and doesn't call again
    expect(calls).toBe(1);
    expect(await db.alert.count({ where: { kind: "outbox_uncertain" } })).toBe(1);
  });

  it("a rate-limited publish waits without using an attempt", async () => {
    const b = await makeCafe();
    setPlatformPublishers({ FACEBOOK: async () => { throw new RetryLaterError("throttled", 15 * 60_000); } });
    await db.platformAccount.create({ data: { businessId: b.id, platform: "FACEBOOK", status: "CONNECTED", externalId: "page1" } });
    const post = await db.post.create({ data: { businessId: b.id, groupId: "g3", platform: "FACEBOOK", postType: "NEW_ITEM", timeSlot: "MORNING", caption: "Fresh macchiato this morning.", menuItemIds: [], scheduledAt: addisDate(2030, 1, 1, 8), status: "APPROVED" } });
    await expect(publishPost(b, post.id)).rejects.toBeInstanceOf(RetryLaterError);
    const after = await db.post.findUniqueOrThrow({ where: { id: post.id } });
    expect(after.status).toBe("APPROVED");
    expect(after.publishAttempts).toBe(0);
  });

  it("every outbound call goes through safeFetch (timeouts, SSRF checks)", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const walk = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? (f === "generated" ? [] : walk(join(d, f))) : /\.tsx?$/.test(f) ? [join(d, f)] : []));
    const raw = walk("src").filter((f) => !f.endsWith(join("lib", "http.ts")) && /(^|[^\w.])fetch\(/.test(readFileSync(f, "utf8")));
    expect(raw).toEqual([]);
  });
});
