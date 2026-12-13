import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { safeEqual, encrypt, decrypt, keyVersionOf } from "@/lib/crypto";
import { parseCallbackData } from "@/lib/telegram/callback-data";
import { tenantDb, TENANT_MODELS, UNSCOPED_MODELS, TenantViolationError } from "@/lib/tenant";
import { hit } from "@/lib/rate-limit";
import { assertSafeUrl, UnsafeUrlError } from "@/lib/http";
import { securityHeaders } from "@/lib/security-headers";
import { envProblems } from "@/lib/env";
import { rotateTokenKeys } from "@/lib/platforms/token-rotation";
import { gate } from "@/lib/runtime/policy";
import { handleUpdate } from "@/lib/telegram/router";
import { addisDate } from "@/lib/time";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { imageSignature, postImagePath } from "@/lib/content/image-url";
import { GET as getImage } from "@/app/api/images/[file]/route";
import { hasDb, makeCafe, resetDb } from "./helpers";

describe("Secrets", () => {
  it("compares secrets in constant time, whatever the lengths", () => {
    expect(safeEqual("test-webhook-secret", "test-webhook-secret")).toBe(true);
    expect(safeEqual("test-webhook-secret", "test-webhook-secreT")).toBe(false);
    expect(safeEqual("short", "a-much-longer-secret-value")).toBe(false);
    expect(safeEqual(null, "x")).toBe(false);
    expect(safeEqual("", "")).toBe(false);
  });
});

describe("Untrusted input", () => {
  it("accepts only well-formed callback data with a known kind", () => {
    expect(parseCallbackData("ap:cmabc123:y")).toEqual({ kind: "ap", args: ["cmabc123", "y"], raw: "ap:cmabc123:y" });
    expect(parseCallbackData("consent:y")?.kind).toBe("consent");
    for (const bad of ["", "zz:1", "ap", "ap:../../x:y", "ap:a:b:c:d:e", `ap:${"x".repeat(70)}`, "ap:'; drop table:y", 42, null]) {
      expect(parseCallbackData(bad)).toBeNull();
    }
  });

  it("sends people back only to a page on this site after sign-in (no open redirect)", () => {
    expect(safeRedirectPath("/app/goal")).toBe("/app/goal");
    expect(safeRedirectPath("/app/agents?run=abc#trace")).toBe("/app/agents?run=abc#trace");
    expect(safeRedirectPath("/welcome?new=1")).toBe("/welcome?new=1");
    for (const bad of ["//evil.example", "//evil.example/app", "/\\evil.example", "/\\/evil.example", "https://evil.example/app", "javascript:alert(1)", "app", "", "  ", "/app\n//evil", null, undefined]) {
      expect(safeRedirectPath(bad as string | null | undefined)).toBe("/app");
    }
    expect(safeRedirectPath("//evil.example", "/")).toBe("/");
  });

  it("refuses URLs that could reach inside the network (SSRF)", () => {
    expect(assertSafeUrl("https://api.telegram.org/bot1/getMe").hostname).toBe("api.telegram.org");
    for (const bad of ["http://api.telegram.org/x", "https://169.254.169.254/latest/meta-data", "https://127.0.0.1/", "https://[::1]/", "https://localhost/", "https://user:pw@api.telegram.org/", "https://api.telegram.org:8443/", "https://evil.example.com/", "file:///etc/passwd", "not a url"]) {
      expect(() => assertSafeUrl(bad)).toThrow(UnsafeUrlError);
    }
  });
});

describe("Headers", () => {
  it("sends a CSP and the standard security headers", () => {
    const prod = Object.fromEntries(securityHeaders(false).map((h) => [h.key, h.value]));
    expect(prod["Content-Security-Policy"]).toContain("default-src 'self'");
    expect(prod["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(prod["Content-Security-Policy"]).toContain("object-src 'none'");
    expect(prod["Content-Security-Policy"]).not.toContain("unsafe-eval");
    expect(prod["X-Content-Type-Options"]).toBe("nosniff");
    expect(prod["Strict-Transport-Security"]).toContain("max-age=");
    expect(prod["X-Frame-Options"]).toBe("DENY");
  });
});

describe("Configuration", () => {
  const good = { NODE_ENV: "production", DATABASE_URL: "postgresql://u:p@h/db", BETTER_AUTH_SECRET: "x".repeat(40), TICK_SECRET: "t".repeat(24), APP_URL: "https://buna.example.com" };
  it("passes a complete production configuration", () => {
    expect(envProblems(good)).toEqual([]);
  });
  it("names every problem in a bad one", () => {
    const problems = envProblems({ NODE_ENV: "production", DATABASE_URL: "mysql://x", BETTER_AUTH_SECRET: "short", TELEGRAM_BOT_TOKEN: "1:abc", TOKEN_ENCRYPTION_KEY: "not-32-bytes", META_APP_ID: "1", TELEGRAM_SANDBOX: "1" });
    const text = problems.join(" ");
    for (const name of ["DATABASE_URL", "BETTER_AUTH_SECRET", "TICK_SECRET", "TELEGRAM_WEBHOOK_SECRET", "TOKEN_ENCRYPTION_KEY", "META_APP_ID and META_APP_SECRET", "APP_URL", "TELEGRAM_SANDBOX"]) expect(text).toContain(name);
  });
});

describe("Token encryption with key versions", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env.TOKEN_ENCRYPTION_KEY = saved.TOKEN_ENCRYPTION_KEY;
    process.env.TOKEN_ENCRYPTION_KEY_VERSION = saved.TOKEN_ENCRYPTION_KEY_VERSION;
    process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS = saved.TOKEN_ENCRYPTION_PREVIOUS_KEYS;
  });

  it("encrypts with the current key, reads old keys, and detects tampering", () => {
    const k1 = randomBytes(32).toString("base64");
    const k2 = randomBytes(32).toString("base64");
    process.env.TOKEN_ENCRYPTION_KEY = k1;
    process.env.TOKEN_ENCRYPTION_KEY_VERSION = "1";
    const old = encrypt("page-token-123");
    expect(keyVersionOf(old)).toBe(1);
    // Rotate: version 2 is current, version 1 stays readable.
    process.env.TOKEN_ENCRYPTION_KEY = k2;
    process.env.TOKEN_ENCRYPTION_KEY_VERSION = "2";
    process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS = `1:${k1}`;
    expect(decrypt(old)).toBe("page-token-123");
    expect(keyVersionOf(encrypt("x"))).toBe(2);
    const [v, iv, tag, ct] = old.split(".");
    // Flip the first ciphertext character: it always changes the decoded bytes (the last one may only
    // touch padding bits), so the authentication tag must fail.
    const flipped = `${v}.${iv}.${tag}.${ct[0] === "A" ? "B" : "A"}${ct.slice(1)}`;
    expect(() => decrypt(flipped)).toThrow();
    // Without the old key, an old token can't be read (and says why).
    process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS = "";
    expect(() => decrypt(old)).toThrow(/key version 1/);
  });

  describe.skipIf(!hasDb)("rotation", () => {
    beforeEach(resetDb);
    it("re-encrypts every stored token with the new key, once", async () => {
      const b = await makeCafe();
      const k1 = randomBytes(32).toString("base64");
      process.env.TOKEN_ENCRYPTION_KEY = k1;
      process.env.TOKEN_ENCRYPTION_KEY_VERSION = "1";
      await db.platformAccount.create({ data: { businessId: b.id, platform: "FACEBOOK", status: "CONNECTED", accessTokenEnc: encrypt("fb-token"), tokenKeyVersion: 1 } });
      process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("base64");
      process.env.TOKEN_ENCRYPTION_KEY_VERSION = "2";
      process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS = `1:${k1}`;
      expect(await rotateTokenKeys()).toEqual({ rotated: 1, skipped: 0 });
      expect(await rotateTokenKeys()).toEqual({ rotated: 0, skipped: 1 });
      const row = await db.platformAccount.findFirstOrThrow({ where: { businessId: b.id } });
      expect(row.tokenKeyVersion).toBe(2);
      process.env.TOKEN_ENCRYPTION_PREVIOUS_KEYS = "";
      expect(decrypt(row.accessTokenEnc!)).toBe("fb-token");
    });
  });
});

describe.skipIf(!hasDb)("Tenant isolation, enforced centrally", () => {
  beforeEach(resetDb);

  it("lists every model that has a businessId as scoped or deliberately unscoped", () => {
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    const withBusiness = [...schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)].filter(([, , body]) => /^\s+businessId\s+String/m.test(body)).map(([, name]) => name);
    for (const m of withBusiness) expect(TENANT_MODELS.has(m) || UNSCOPED_MODELS.has(m), `${m} must be in TENANT_MODELS or UNSCOPED_MODELS`).toBe(true);
  });

  it("a café can only see and change its own rows", async () => {
    const a = await makeCafe({ name: "A" });
    const b = await makeCafe({ name: "B" });
    const bItem = await db.menuItem.findFirstOrThrow({ where: { businessId: b.id } });
    const asA = tenantDb(a.id);
    expect((await asA.menuItem.findMany()).every((m) => m.businessId === a.id)).toBe(true);
    expect(await asA.menuItem.findUnique({ where: { id: bItem.id } })).toBeNull();
    expect(await asA.menuItem.findFirst({ where: { name: bItem.name, businessId: undefined } }).then((r) => r?.businessId)).toBe(a.id);
    expect((await asA.menuItem.updateMany({ where: { id: bItem.id }, data: { priceCents: 1 } })).count).toBe(0);
    await expect(asA.menuItem.update({ where: { id: bItem.id }, data: { priceCents: 1 } })).rejects.toThrow();
    await expect(asA.menuItem.delete({ where: { id: bItem.id } })).rejects.toThrow();
    await expect(asA.menuItem.create({ data: { businessId: b.id, name: "x", category: "x", priceCents: 1, costFloorCents: 0 } })).rejects.toThrow(TenantViolationError);
    await expect(asA.menuItem.findMany({ where: { businessId: b.id } })).rejects.toThrow(TenantViolationError);
    await expect(asA.business.findUnique({ where: { id: b.id } })).rejects.toThrow(TenantViolationError);
    // A create without a businessId is put in the caller's café.
    const made = await asA.menuItem.create({ data: { name: "Tea", category: "tea", priceCents: 3000, costFloorCents: 1000 } as never });
    expect(made.businessId).toBe(a.id);
    expect((await db.menuItem.findUniqueOrThrow({ where: { id: bItem.id } })).priceCents).toBe(bItem.priceCents);
  });
});

describe.skipIf(!hasDb)("Roles and rate limits", () => {
  beforeEach(resetDb);

  it("checks the owner's Telegram id on approval buttons: a customer or staff tap does nothing", async () => {
    const b = await makeCafe({ clockOffsetMinutes: Math.round((addisDate(2027, 1, 4, 9).getTime() - Date.now()) / 60_000) });
    const g = await db.goal.create({ data: { businessId: b.id, jobText: "x", status: "ACTIVE", hiringStep: "DONE", target: 100, budgetCents: 400_000, deadline: addisDate(2027, 3, 1), window: { days: [1], startHour: 14, endHour: 17 }, agreedAt: addisDate(2027, 1, 1) } });
    const item = await db.menuItem.findFirstOrThrow({ where: { businessId: b.id, name: "Macchiato" } });
    const input = { goalId: g.id, planId: null, campaign: { key: "c1", name: "x", workstream: "w", offer: { type: "TWO_FOR_ONE" as const, itemId: item.id }, window: { days: [1], startHour: 15, endHour: 17 }, startDate: "2027-01-05", endDate: "2027-01-20", budgetBirr: 1200, platforms: ["TELEGRAM" as const] } };
    const q = await gate({ business: b, capability: "create_offer", actor: "manager", input, idempotencyKey: "o1", goalId: g.id });
    const tap = (from: number, n: number) => handleUpdate({ update_id: 880_000 + n, callback_query: { id: `cb${n}`, from: { id: from, first_name: "X" }, data: `ap:${q.approvalId}:y`, message: { message_id: 1, date: 0, chat: { id: from, type: "private" } } } });
    await tap(2001, 1); // staff
    await tap(7777, 2); // a stranger
    const { drain } = await import("@/lib/jobs/runner");
    await drain({ maxMs: 5_000, workerId: "t" });
    expect((await db.approval.findUniqueOrThrow({ where: { id: q.approvalId! } })).status).toBe("PENDING");
  });

  it("limits each key in its window, independently of other keys", async () => {
    const now = new Date("2027-01-05T10:00:00Z");
    const l = { limit: 3, windowMs: 60_000 };
    const results = [];
    for (let i = 0; i < 5; i++) results.push((await hit("claim:a:1", l, now)).allowed);
    expect(results).toEqual([true, true, true, false, false]);
    expect((await hit("claim:a:2", l, now)).allowed).toBe(true);
    expect((await hit("claim:a:1", l, new Date(now.getTime() + 61_000))).allowed).toBe(true);
  });
});

describe.skipIf(!hasDb)("Post images", () => {
  beforeEach(async () => {
    await resetDb();
    process.env.BUNA_SKIP_RENDER = "1";
  });
  afterEach(() => {
    delete process.env.BUNA_SKIP_RENDER;
  });

  const fetchImage = (path: string) => {
    const url = new URL(path, "https://buna.test");
    const file = url.pathname.split("/").pop()!;
    return getImage(new Request(url), { params: Promise.resolve({ file }) });
  };

  it("serves a post that isn't public yet only with Buna's signature; published posts are public", async () => {
    const b = await makeCafe();
    const post = await db.post.create({
      data: { businessId: b.id, groupId: "g-img", platform: "INSTAGRAM", postType: "NEW_ITEM", timeSlot: "MORNING", caption: "Fresh macchiato.", menuItemIds: [], scheduledAt: new Date(), status: "PENDING_APPROVAL", image: { template: "feed" } },
    });
    // A draft: no signature, a wrong one, or another post's signature → not found.
    expect((await fetchImage(`/api/images/${post.id}.png`)).status).toBe(404);
    expect((await fetchImage(`/api/images/${post.id}.png?s=${"x".repeat(32)}`)).status).toBe(404);
    expect((await fetchImage(`/api/images/${post.id}.png?s=${imageSignature("someotherpostid1234")}`)).status).toBe(404);
    // Buna's own signed link works (the dashboard, and Meta or TikTok pulling an approved post).
    const signed = await fetchImage(postImagePath(post.id, "png"));
    expect(signed.status).toBe(200);
    expect(signed.headers.get("cache-control")).toContain("private");
    // Once it's published it's public anyway.
    await db.post.update({ where: { id: post.id }, data: { status: "PUBLISHED" } });
    const pub = await fetchImage(`/api/images/${post.id}.png`);
    expect(pub.status).toBe(200);
    expect(pub.headers.get("cache-control")).toContain("public");
    // A skipped post is never served.
    await db.post.update({ where: { id: post.id }, data: { status: "SKIPPED" } });
    expect((await fetchImage(postImagePath(post.id, "png"))).status).toBe(404);
  });
});
