import { z } from "zod";
import { createHmac, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { requireEnv } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";

/**
 * Signed OAuth `state` (CSRF protection): which business and user started the connect flow.
 * The nonce is also kept in a short-lived cookie on the owner's browser and cleared when the callback
 * uses it, so a state works once, and only in the browser that started the flow.
 */
export type OAuthState = { businessId: string; userId: string; platform: "meta" | "tiktok"; exp: number; nonce?: string };

const STATE_TTL_MS = 15 * 60_000;
const nonceCookie = (platform: OAuthState["platform"]) => `buna_oauth_${platform}`;

function sig(payload: string): string {
  return createHmac("sha256", requireEnv("BETTER_AUTH_SECRET", "OAuth state")).update(payload).digest("base64url");
}

export function signState(s: Omit<OAuthState, "exp">, ttlMs = STATE_TTL_MS): string {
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

/** Starts a connect flow: a signed state with a fresh nonce, and the nonce in this browser's cookie. */
export async function startOAuthState(s: Omit<OAuthState, "exp" | "nonce">): Promise<string> {
  const nonce = randomBytes(16).toString("base64url");
  (await cookies()).set(nonceCookie(s.platform), nonce, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax", // the provider sends the owner back with a top-level GET, which carries lax cookies
    path: "/api/connect",
    maxAge: STATE_TTL_MS / 1000,
  });
  return signState({ ...s, nonce });
}

/** The callback's check: a valid signature, not expired, and the nonce this browser holds. Works once. */
export async function consumeOAuthState(state: string | null, platform: OAuthState["platform"]): Promise<OAuthState | null> {
  const jar = await cookies();
  const held = jar.get(nonceCookie(platform))?.value ?? null;
  jar.delete({ name: nonceCookie(platform), path: "/api/connect" });
  const data = verifyState(state, platform);
  if (!data?.nonce || !safeEqual(data.nonce, held)) return null;
  return data;
}
