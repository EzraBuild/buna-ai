import { classifyHttp, safeFetch, withRetry } from "@/lib/http";
import { callPlatform } from "@/lib/platforms/guard";
import { db } from "@/lib/db";
import type { Business, Post } from "@/generated/prisma/client";
import { env, requireEnv, appUrl } from "@/lib/env";
import { currentKeyVersion, decrypt, encrypt } from "@/lib/crypto";
import { postImageUrl } from "@/lib/content/image-url";
import type { RecentPost } from "@/lib/platforms/audience";

/**
 * Meta Graph API: the café's Facebook Page and its linked Instagram professional account.
 * The app runs in Development mode, so it can publish to Pages and Instagram accounts its
 * admins own (the demo café). Serving other businesses needs Meta's app review.
 */

export const META_SCOPES = ["pages_show_list", "pages_manage_posts", "pages_read_engagement", "read_insights", "instagram_basic", "instagram_content_publish", "business_management"];

const version = () => env().META_GRAPH_VERSION ?? "v27.0";
const graph = (path: string) => `https://graph.facebook.com/${version()}/${path.replace(/^\//, "")}`;

/** Graph API throttling codes (app, user, page, and per-call limits). */
const META_RATE_LIMIT_CODES = new Set([4, 17, 32, 613, 80001, 80004]);

export class MetaError extends Error {
  constructor(
    public readonly code: number,
    public readonly subcode: number | undefined,
    message: string,
    public readonly httpStatus: number | null = null,
    public readonly flaggedTransient = false,
  ) {
    super(`Meta API error ${code}${subcode ? `/${subcode}` : ""}: ${message}`);
    this.name = "MetaError";
  }
  /** Throttled: the call was not processed. Meta gives no Retry-After; its windows are minutes long. */
  get isRateLimited(): boolean {
    return META_RATE_LIMIT_CODES.has(this.code) || this.httpStatus === 429;
  }
  get isTransient(): boolean {
    return this.isRateLimited || this.flaggedTransient || (this.httpStatus !== null && this.httpStatus >= 500);
  }
  /** The token expired or was revoked: the owner must reconnect. */
  get isAuth(): boolean {
    return this.code === 190 || this.code === 102 || this.code === 10 || this.code === 200;
  }
}

/**
 * One Graph API call: guarded by the Meta circuit breaker. A read is retried on throttling, 5xx
 * and timeouts; a POST (it creates a post) only on throttling, which means it wasn't processed.
 * Throttling waits 15 minutes in the job queue rather than in this request.
 */
export async function metaFetch<T>(path: string, params: Record<string, string>, method: "GET" | "POST" = "GET"): Promise<T> {
  const idempotent = method === "GET";
  return callPlatform("meta", () =>
    withRetry(
      () => metaOnce<T>(path, params, method),
      (e) => (e instanceof MetaError ? (e.isRateLimited ? { retry: true, afterMs: 15 * 60_000 } : { retry: idempotent && e.isTransient }) : classifyHttp(null, e, idempotent)),
    ),
  );
}

async function metaOnce<T>(path: string, params: Record<string, string>, method: "GET" | "POST"): Promise<T> {
  const url = new URL(graph(path));
  let res: Response;
  if (method === "GET") {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    res = await safeFetch(url.toString(), { timeoutMs: 20_000 });
  } else {
    res = await safeFetch(url.toString(), { method: "POST", body: new URLSearchParams(params), timeoutMs: 30_000 });
  }
  const body = (await res.json().catch(() => ({}))) as { error?: { code: number; error_subcode?: number; message: string; is_transient?: boolean } } & T;
  if (!res.ok || body.error) throw new MetaError(body.error?.code ?? res.status, body.error?.error_subcode, body.error?.message ?? `HTTP ${res.status}`, res.status, body.error?.is_transient === true);
  return body;
}

export function metaRedirectUri(): string {
  return `${appUrl()}/api/connect/meta/callback`;
}

export function metaAuthorizeUrl(state: string): string {
  const u = new URL(`https://www.facebook.com/${version()}/dialog/oauth`);
  u.searchParams.set("client_id", requireEnv("META_APP_ID", "Facebook and Instagram"));
  u.searchParams.set("redirect_uri", metaRedirectUri());
  u.searchParams.set("state", state);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", META_SCOPES.join(","));
  return u.toString();
}

/** Code -> long-lived user token -> the Page token and its Instagram account, stored encrypted. */
export async function connectMeta(businessId: string, code: string): Promise<{ page: string; instagram: string | null }> {
  const appId = requireEnv("META_APP_ID", "Facebook and Instagram");
  const secret = requireEnv("META_APP_SECRET", "Facebook and Instagram");
  const short = await metaFetch<{ access_token: string }>("oauth/access_token", { client_id: appId, client_secret: secret, redirect_uri: metaRedirectUri(), code });
  const long = await metaFetch<{ access_token: string; expires_in?: number }>("oauth/access_token", { grant_type: "fb_exchange_token", client_id: appId, client_secret: secret, fb_exchange_token: short.access_token });
  const pages = await metaFetch<{ data: { id: string; name: string; access_token: string; followers_count?: number; fan_count?: number; instagram_business_account?: { id: string; username?: string; followers_count?: number } }[] }>(
    "me/accounts",
    { access_token: long.access_token, fields: "id,name,access_token,followers_count,fan_count,instagram_business_account{id,username,followers_count}" },
  );
  if (pages.data.length === 0) throw new Error("No Facebook Page found on this account. Create a Page for the café first, then connect again.");
  const page = pages.data.find((p) => p.instagram_business_account) ?? pages.data[0];
  const tokenEnc = encrypt(page.access_token);
  const now = new Date();
  await db.platformAccount.upsert({
    where: { businessId_platform: { businessId, platform: "FACEBOOK" } },
    create: { businessId, platform: "FACEBOOK", status: "CONNECTED", externalId: page.id, displayName: page.name, accessTokenEnc: tokenEnc, tokenKeyVersion: currentKeyVersion(), followers: page.followers_count ?? page.fan_count ?? null, scopes: META_SCOPES.join(","), connectedAt: now },
    update: { status: "CONNECTED", externalId: page.id, displayName: page.name, accessTokenEnc: tokenEnc, tokenKeyVersion: currentKeyVersion(), followers: page.followers_count ?? page.fan_count ?? null, lastError: null, connectedAt: now },
  });
  const ig = page.instagram_business_account;
  if (ig) {
    await db.platformAccount.upsert({
      where: { businessId_platform: { businessId, platform: "INSTAGRAM" } },
      create: { businessId, platform: "INSTAGRAM", status: "CONNECTED", externalId: ig.id, displayName: ig.username ? `@${ig.username}` : "Instagram", accessTokenEnc: tokenEnc, tokenKeyVersion: currentKeyVersion(), followers: ig.followers_count ?? null, scopes: META_SCOPES.join(","), connectedAt: now },
      update: { status: "CONNECTED", externalId: ig.id, displayName: ig.username ? `@${ig.username}` : "Instagram", accessTokenEnc: tokenEnc, tokenKeyVersion: currentKeyVersion(), followers: ig.followers_count ?? null, lastError: null, connectedAt: now },
    });
  }
  return { page: page.name, instagram: ig?.username ?? null };
}

async function account(businessId: string, platform: "FACEBOOK" | "INSTAGRAM") {
  const a = await db.platformAccount.findUnique({ where: { businessId_platform: { businessId, platform } } });
  if (!a || a.status !== "CONNECTED" || !a.accessTokenEnc || !a.externalId) return null;
  return { id: a.externalId, token: decrypt(a.accessTokenEnc) };
}

export function publicImageUrl(postId: string, ext: "jpg" | "png"): string {
  // Signed: Meta pulls the image while the post is still APPROVED (not yet public).
  return postImageUrl(postId, ext);
}

export async function publishFacebook(business: Business, post: Post): Promise<{ externalId: string; url: string | null }> {
  const a = await account(business.id, "FACEBOOK");
  if (!a) throw new MetaError(190, undefined, "Facebook isn't connected");
  const res = await metaFetch<{ id: string; post_id?: string }>(`${a.id}/photos`, { url: publicImageUrl(post.id, "jpg"), caption: post.caption, access_token: a.token }, "POST");
  const postId = res.post_id ?? res.id;
  return { externalId: postId, url: `https://www.facebook.com/${postId}` };
}

export async function publishInstagram(business: Business, post: Post): Promise<{ externalId: string; url: string | null }> {
  const a = await account(business.id, "INSTAGRAM");
  if (!a) throw new MetaError(190, undefined, "Instagram isn't connected");
  const container = await metaFetch<{ id: string }>(`${a.id}/media`, { image_url: publicImageUrl(post.id, "jpg"), caption: post.caption, access_token: a.token }, "POST");
  for (let i = 0; i < 10; i++) {
    const s = await metaFetch<{ status_code?: string }>(container.id, { fields: "status_code", access_token: a.token });
    if (s.status_code === "FINISHED") break;
    if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`Instagram couldn't process the image (${s.status_code}).`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  const published = await metaFetch<{ id: string }>(`${a.id}/media_publish`, { creation_id: container.id, access_token: a.token }, "POST");
  const permalink = await metaFetch<{ permalink?: string }>(published.id, { fields: "permalink", access_token: a.token }).catch(() => ({ permalink: undefined }));
  return { externalId: published.id, url: permalink.permalink ?? null };
}

/** Reactions and comments on a published post, for the Analyst. */
export async function fetchPostStats(business: Business, post: Post): Promise<{ reactions: number; comments: number } | null> {
  if (!post.externalId) return null;
  if (post.platform === "FACEBOOK") {
    const a = await account(business.id, "FACEBOOK");
    if (!a) return null;
    const r = await metaFetch<{ reactions?: { summary?: { total_count: number } }; comments?: { summary?: { total_count: number } } }>(post.externalId, { fields: "reactions.summary(true),comments.summary(true)", access_token: a.token });
    return { reactions: r.reactions?.summary?.total_count ?? 0, comments: r.comments?.summary?.total_count ?? 0 };
  }
  if (post.platform === "INSTAGRAM") {
    const a = await account(business.id, "INSTAGRAM");
    if (!a) return null;
    const r = await metaFetch<{ like_count?: number; comments_count?: number }>(post.externalId, { fields: "like_count,comments_count", access_token: a.token });
    return { reactions: r.like_count ?? 0, comments: r.comments_count ?? 0 };
  }
  return null;
}

/** Followers and recent posts with reactions: part of the baseline. */
export async function readMetaBaseline(business: Business): Promise<{ sources: string[]; failures: string[]; recentPosts: RecentPost[] }> {
  const sources: string[] = [];
  const failures: string[] = [];
  const recentPosts: RecentPost[] = [];
  const fb = await account(business.id, "FACEBOOK").catch(() => null);
  if (fb) {
    try {
      const p = await metaFetch<{ followers_count?: number; fan_count?: number }>(fb.id, { fields: "followers_count,fan_count", access_token: fb.token });
      const followers = p.followers_count ?? p.fan_count ?? null;
      await db.platformAccount.updateMany({ where: { businessId: business.id, platform: "FACEBOOK" }, data: { followers } });
      sources.push(`Facebook Page: ${followers ?? "?"} followers`);
      const posts = await metaFetch<{ data: { message?: string; created_time: string; reactions?: { summary?: { total_count: number } }; comments?: { summary?: { total_count: number } } }[] }>(`${fb.id}/posts`, {
        fields: "message,created_time,reactions.summary(true),comments.summary(true)",
        limit: "10",
        access_token: fb.token,
      });
      for (const x of posts.data) recentPosts.push({ platform: "FACEBOOK", text: (x.message ?? "").slice(0, 200), reactions: x.reactions?.summary?.total_count ?? 0, comments: x.comments?.summary?.total_count ?? 0, at: x.created_time });
    } catch (e) {
      failures.push(`Facebook: ${e instanceof Error ? e.message : String(e)}`);
      if (e instanceof MetaError && e.isAuth) await markExpired(business.id, "FACEBOOK", e.message);
    }
  }
  const ig = await account(business.id, "INSTAGRAM").catch(() => null);
  if (ig) {
    try {
      const p = await metaFetch<{ followers_count?: number }>(ig.id, { fields: "followers_count", access_token: ig.token });
      await db.platformAccount.updateMany({ where: { businessId: business.id, platform: "INSTAGRAM" }, data: { followers: p.followers_count ?? null } });
      sources.push(`Instagram: ${p.followers_count ?? "?"} followers`);
      const media = await metaFetch<{ data: { caption?: string; like_count?: number; comments_count?: number; timestamp: string }[] }>(`${ig.id}/media`, { fields: "caption,like_count,comments_count,timestamp", limit: "10", access_token: ig.token });
      for (const x of media.data) recentPosts.push({ platform: "INSTAGRAM", text: (x.caption ?? "").slice(0, 200), reactions: x.like_count ?? 0, comments: x.comments_count ?? 0, at: x.timestamp });
    } catch (e) {
      failures.push(`Instagram: ${e instanceof Error ? e.message : String(e)}`);
      if (e instanceof MetaError && e.isAuth) await markExpired(business.id, "INSTAGRAM", e.message);
    }
  }
  return { sources, failures, recentPosts };
}

export async function markExpired(businessId: string, platform: "FACEBOOK" | "INSTAGRAM" | "TIKTOK", reason: string): Promise<void> {
  const res = await db.platformAccount.updateMany({ where: { businessId, platform, status: "CONNECTED" }, data: { status: "EXPIRED", lastError: reason.slice(0, 300) } });
  if (res.count) {
    const { onPlatformLost } = await import("@/lib/runtime/menu-changes");
    await onPlatformLost(businessId, platform, "the connection has expired");
  }
}
