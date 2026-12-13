import { classifyHttp, safeFetch, withRetry } from "@/lib/http";
import { callPlatform } from "@/lib/platforms/guard";
import { db } from "@/lib/db";
import type { Business, Post } from "@/generated/prisma/client";
import { appUrl, requireEnv } from "@/lib/env";
import { currentKeyVersion, decrypt, encrypt } from "@/lib/crypto";
import { postImageUrl } from "@/lib/content/image-url";
import { businessNow, addisDayKey, MS_DAY } from "@/lib/time";

/**
 * TikTok Content Posting API, Upload mode: photo posts go to the owner's TikTok inbox, where they
 * add a sound and publish. (Direct posts from unaudited apps are private-only.) At most 5 pending
 * shares a day; photos must be JPEG/WebP pulled from a verified URL prefix.
 */

export const TIKTOK_SCOPES = ["user.info.basic", "video.upload"];
export const TIKTOK_DAILY_LIMIT = 5;

export class TikTokError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly httpStatus: number | null = null,
  ) {
    super(`TikTok API error ${code}: ${message}`);
    this.name = "TikTokError";
  }
  get isRateLimited(): boolean {
    return this.code === "rate_limit_exceeded" || this.httpStatus === 429;
  }
  get isTransient(): boolean {
    return this.isRateLimited || this.code === "internal_error" || (this.httpStatus !== null && this.httpStatus >= 500);
  }
  get isAuth(): boolean {
    return ["access_token_invalid", "scope_not_authorized", "token_not_authorized_for_specified_endpoint"].includes(this.code);
  }
  /** Can't be fixed by retrying: fall back to a ready-to-post kit. */
  get useKit(): boolean {
    return ["spam_risk_too_many_pending_share", "url_ownership_unverified", "unaudited_client_can_only_post_to_private_accounts", "app_version_check_failed", "privacy_level_option_mismatch"].includes(this.code);
  }
}

export function tiktokRedirectUri(): string {
  return `${appUrl()}/api/connect/tiktok/callback`;
}

export function tiktokAuthorizeUrl(state: string): string {
  const u = new URL("https://www.tiktok.com/v2/auth/authorize/");
  u.searchParams.set("client_key", requireEnv("TIKTOK_CLIENT_KEY", "TikTok"));
  u.searchParams.set("scope", TIKTOK_SCOPES.join(","));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("redirect_uri", tiktokRedirectUri());
  u.searchParams.set("state", state);
  return u.toString();
}

type TokenResponse = { access_token: string; expires_in: number; open_id: string; refresh_token: string; refresh_expires_in: number; scope: string; error?: string; error_description?: string };

/** Guarded by the TikTok breaker; retried on rate limits, and on 5xx and timeouts when it creates nothing. */
function tiktokCall<T>(idempotent: boolean, fn: () => Promise<T>): Promise<T> {
  return callPlatform("tiktok", () =>
    withRetry(fn, (e) => (e instanceof TikTokError ? (e.isRateLimited ? { retry: true, afterMs: 60_000 } : { retry: idempotent && e.isTransient }) : classifyHttp(null, e, idempotent))),
  );
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  return tiktokCall(true, () => tokenRequestOnce(params));
}

async function tokenRequestOnce(params: Record<string, string>): Promise<TokenResponse> {
  const res = await safeFetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: requireEnv("TIKTOK_CLIENT_KEY", "TikTok"), client_secret: requireEnv("TIKTOK_CLIENT_SECRET", "TikTok"), ...params }),
    timeoutMs: 20_000,
  });
  const body = (await res.json()) as TokenResponse;
  if (!res.ok || body.error || !body.access_token) throw new TikTokError(body.error ?? String(res.status), body.error_description ?? "token request failed", res.status);
  return body;
}

export async function connectTikTok(businessId: string, code: string): Promise<string> {
  const t = await tokenRequest({ code, grant_type: "authorization_code", redirect_uri: tiktokRedirectUri() });
  let displayName = "TikTok";
  try {
    const me = await tiktokCall(true, () => safeFetch("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name", { headers: { authorization: `Bearer ${t.access_token}` }, timeoutMs: 15_000 }));
    const body = (await me.json()) as { data?: { user?: { display_name?: string } } };
    displayName = body.data?.user?.display_name ?? displayName;
  } catch {
    // The display name is cosmetic; the connection still works.
  }
  const now = new Date();
  const data = {
    status: "CONNECTED" as const,
    externalId: t.open_id,
    displayName,
    accessTokenEnc: encrypt(t.access_token),
    refreshTokenEnc: encrypt(t.refresh_token),
    tokenKeyVersion: currentKeyVersion(),
    tokenExpiresAt: new Date(now.getTime() + t.expires_in * 1000),
    scopes: t.scope,
    lastError: null,
    connectedAt: now,
  };
  await db.platformAccount.upsert({ where: { businessId_platform: { businessId, platform: "TIKTOK" } }, create: { businessId, platform: "TIKTOK", ...data }, update: data });
  return displayName;
}

async function accessToken(businessId: string): Promise<string> {
  const a = await db.platformAccount.findUnique({ where: { businessId_platform: { businessId, platform: "TIKTOK" } } });
  if (!a || a.status !== "CONNECTED" || !a.accessTokenEnc) throw new TikTokError("access_token_invalid", "TikTok isn't connected");
  if (a.tokenExpiresAt && a.tokenExpiresAt.getTime() - Date.now() < 10 * 60_000 && a.refreshTokenEnc) {
    const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: decrypt(a.refreshTokenEnc) });
    await db.platformAccount.update({
      where: { id: a.id },
      data: { accessTokenEnc: encrypt(t.access_token), refreshTokenEnc: encrypt(t.refresh_token), tokenExpiresAt: new Date(Date.now() + t.expires_in * 1000) },
    });
    return t.access_token;
  }
  return decrypt(a.accessTokenEnc);
}

/** Send a photo post to the owner's TikTok inbox (they add a sound and publish). */
export async function uploadPhotoDraft(business: Business, post: Post): Promise<{ externalId: string; url: string | null }> {
  const today = addisDayKey(businessNow(business));
  const sentToday = await db.post.count({
    where: { businessId: business.id, platform: "TIKTOK", status: "PUBLISHED", publishedAt: { gte: new Date(Date.now() - MS_DAY) } },
  });
  if (sentToday >= TIKTOK_DAILY_LIMIT) throw new TikTokError("spam_risk_too_many_pending_share", `Already ${sentToday} TikTok drafts in the last day (limit ${TIKTOK_DAILY_LIMIT}) on ${today}`);
  const token = await accessToken(business.id);
  const [firstLine] = post.caption.split("\n");
  return tiktokCall(false, async () => {
    const res = await safeFetch("https://open.tiktokapis.com/v2/post/publish/content/init/", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8" },
      body: JSON.stringify({
        media_type: "PHOTO",
        post_mode: "MEDIA_UPLOAD",
        post_info: { title: firstLine.slice(0, 89), description: post.caption.slice(0, 3900) },
        source_info: { source: "PULL_FROM_URL", photo_images: [postImageUrl(post.id, "jpg")], photo_cover_index: 0 },
      }),
      timeoutMs: 30_000,
    });
    const body = (await res.json().catch(() => ({}))) as { data?: { publish_id?: string }; error?: { code?: string; message?: string } };
    if (!res.ok || (body.error?.code && body.error.code !== "ok") || !body.data?.publish_id) {
      throw new TikTokError(body.error?.code ?? String(res.status), body.error?.message ?? "upload failed", res.status);
    }
    return { externalId: body.data.publish_id, url: null };
  });
}
