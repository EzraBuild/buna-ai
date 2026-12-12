import { RetryLaterError } from "@/lib/http";

/**
 * Telegram's limits (core.telegram.org/bots/faq): about 30 messages a second overall, about one a
 * second in a private chat (short bursts are fine), and 20 a minute in a group or channel. Sends
 * through the real API are paced by token buckets: each send reserves a token and waits until it
 * is due, so a broadcast goes out in order at a safe rate. A 429 from Telegram is the backstop
 * (retried after its retry_after). Pacing is per server instance; broadcasts run inside one job.
 */
export class TokenBucket {
  private tokens: number;
  private last: number;
  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number,
    private readonly now: () => number = Date.now,
  ) {
    this.tokens = capacity;
    this.last = now();
  }
  /** Reserve one token; returns how long to wait (ms) until it is due. */
  take(): number {
    const t = this.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((t - this.last) / 1000) * this.refillPerSec);
    this.last = t;
    this.tokens -= 1;
    return this.tokens >= 0 ? 0 : Math.ceil((-this.tokens / this.refillPerSec) * 1000);
  }
}

export class TelegramPacer {
  private readonly global: TokenBucket;
  private readonly chats = new Map<string, { bucket: TokenBucket; used: number }>();
  constructor(
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    private readonly maxWaitMs = 20_000,
  ) {
    this.global = new TokenBucket(30, 25, now);
  }

  private chat(chatId: string): TokenBucket {
    let c = this.chats.get(chatId);
    if (!c) {
      const group = chatId.startsWith("-") || chatId.startsWith("@");
      c = { bucket: group ? new TokenBucket(3, 20 / 60, this.now) : new TokenBucket(3, 1, this.now), used: this.now() };
      if (this.chats.size > 5000) {
        for (const [k, v] of this.chats) if (this.now() - v.used > 120_000) this.chats.delete(k);
      }
      this.chats.set(chatId, c);
    }
    c.used = this.now();
    return c.bucket;
  }

  /** Wait until a send to this chat is within the limits. */
  async pace(chatId: string): Promise<number> {
    const wait = Math.max(this.global.take(), this.chat(chatId).take());
    if (wait > this.maxWaitMs) throw new RetryLaterError(`Telegram send queue for ${chatId} is full`, wait);
    if (wait > 0) await this.sleep(wait);
    return wait;
  }
}

export const pacer = new TelegramPacer();
