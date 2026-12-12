import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { hasDb, resetDb } from "./helpers";

// next/server's after() needs a request scope; outside Next it would throw, so stub it.
import { vi } from "vitest";
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), after: () => {} }));

const { POST: webhook } = await import("@/app/api/telegram/webhook/route");
const { GET: tick } = await import("@/app/api/tick/route");

const update = (id: number) => ({ update_id: id, message: { message_id: 1, date: 0, chat: { id: 5, type: "private" }, from: { id: 5, first_name: "A" }, text: "hi" } });

describe.skipIf(!hasDb)("webhook and tick secrets", () => {
  beforeEach(resetDb);

  it("rejects a webhook call without the secret token", async () => {
    const res = await webhook(new Request("http://x/api/telegram/webhook", { method: "POST", body: JSON.stringify(update(1)) }));
    expect(res.status).toBe(401);
    expect(await db.job.count()).toBe(0);
  });

  it("rejects a wrong secret token", async () => {
    const res = await webhook(new Request("http://x", { method: "POST", headers: { "x-telegram-bot-api-secret-token": "nope" }, body: JSON.stringify(update(1)) }));
    expect(res.status).toBe(401);
  });

  it("stores each update once, even when Telegram retries it", async () => {
    const call = () => webhook(new Request("http://x", { method: "POST", headers: { "x-telegram-bot-api-secret-token": "test-webhook-secret" }, body: JSON.stringify(update(42)) }));
    expect((await call()).status).toBe(200);
    expect((await call()).status).toBe(200);
    expect(await db.job.count({ where: { idempotencyKey: "tg:42" } })).toBe(1);
  });

  it("rejects /api/tick without its secret", async () => {
    expect((await tick(new Request("http://x/api/tick"))).status).toBe(401);
    expect((await tick(new Request("http://x/api/tick", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
  });

  it("runs the tick with the secret", async () => {
    const res = await tick(new Request("http://x/api/tick", { headers: { authorization: "Bearer test-tick-secret" } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });
});
