import { createHmac } from "node:crypto";
import { appUrl, requireEnv } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";

/**
 * Post images are served by post id (Meta and TikTok pull them by URL). A post that isn't public yet
 * (a draft, one waiting for the owner, one about to publish) is served only with this signature, so
 * only Buna's own pages and its platform pulls can fetch it. Published posts and kits are public anyway.
 */
export function imageSignature(postId: string): string {
  return createHmac("sha256", requireEnv("BETTER_AUTH_SECRET", "post images")).update(`post-image:${postId}`).digest("base64url").slice(0, 32);
}

export function validImageSignature(postId: string, signature: string | null): boolean {
  return Boolean(signature) && safeEqual(imageSignature(postId), signature!);
}

/** The signed path, for Buna's own pages. */
export function postImagePath(postId: string, ext: "jpg" | "png" = "png"): string {
  return `/api/images/${postId}.${ext}?s=${imageSignature(postId)}`;
}

/** The signed absolute URL, for platforms that pull the image and for kits. */
export function postImageUrl(postId: string, ext: "jpg" | "png" = "png"): string {
  return `${appUrl()}${postImagePath(postId, ext)}`;
}
