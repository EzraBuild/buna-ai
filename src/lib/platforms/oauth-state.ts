import { z } from "zod";
import { createHmac } from "node:crypto";
import { requireEnv } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";

/** Signed OAuth `state` (CSRF protection): which business and user started the connect flow. */
export type OAuthState = { businessId: string; userId: string; platform: "meta" | "tiktok"; exp: number };

function sig(payload: string): string {
  return createHmac("sha256", requireEnv("BETTER_AUTH_SECRET", "OAuth state")).update(payload).digest("base64url");
}

export function signState(s: Omit<OAuthState, "exp">, ttlMs = 15 * 60_000): string {
  const payload = Buffer.from(JSON.stringify({ ...s, exp: Date.now() + ttlMs })).toString("base64url");
  return `${payload}.${sig(payload)}`;
}

export function verifyState(state: string | null, platform: OAuthState["platform"]): OAuthState | null {
  if (!state) return null;
  const [payload, s] = state.split(".");
  if (!payload || !s || !safeEqual(sig(payload), s)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString()) as OAuthState;
    if (data.platform !== platform || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

/** The query string Meta and TikTok send back to the OAuth callbacks. */
export const oauthCallbackQuery = z.object({
  state: z.string().max(2048),
  code: z.string().max(2048).optional(),
  error: z.string().max(500).optional(),
  error_description: z.string().max(1000).optional(),
});
