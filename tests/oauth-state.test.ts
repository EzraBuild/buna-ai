import { beforeEach, describe, expect, it, vi } from "vitest";

// A stand-in for the browser's cookie jar (next/headers needs a request otherwise).
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (opts: string | { name: string }) => void jar.delete(typeof opts === "string" ? opts : opts.name),
  }),
}));

import { consumeOAuthState, signState, startOAuthState } from "@/lib/platforms/oauth-state";

describe("OAuth state for connecting Facebook, Instagram and TikTok", () => {
  beforeEach(() => jar.clear());
  const who = { businessId: "biz1", userId: "user1" };

  it("works once, in the browser that started the flow", async () => {
    const state = await startOAuthState({ ...who, platform: "meta" });
    expect(await consumeOAuthState(state, "meta")).toMatchObject(who);
    // The same state again (a replayed callback link) is refused.
    expect(await consumeOAuthState(state, "meta")).toBeNull();
  });

  it("refuses a state from another browser, another platform, or one without a nonce", async () => {
    const state = await startOAuthState({ ...who, platform: "meta" });
    jar.clear(); // a different browser has no nonce cookie
    expect(await consumeOAuthState(state, "meta")).toBeNull();

    const tiktok = await startOAuthState({ ...who, platform: "tiktok" });
    expect(await consumeOAuthState(tiktok, "meta")).toBeNull();

    // A validly signed state without a nonce (the old format) isn't enough on its own.
    jar.set("buna_oauth_meta", "anything");
    expect(await consumeOAuthState(signState({ ...who, platform: "meta" }), "meta")).toBeNull();
  });

  it("refuses a tampered state", async () => {
    const state = await startOAuthState({ ...who, platform: "meta" });
    const [payload, sig] = state.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, "base64url").toString()), businessId: "someone-else" })).toString("base64url");
    expect(await consumeOAuthState(`${forged}.${sig}`, "meta")).toBeNull();
  });
});
