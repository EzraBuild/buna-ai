import { z } from "zod";
import { db } from "@/lib/db";
import { renderJpeg, renderPng, type ImageSpec } from "@/lib/content/render";
import { log } from "@/lib/log";
import { validImageSignature } from "@/lib/content/image-url";

export const maxDuration = 30;

/**
 * Post images (Meta and TikTok pull them by URL). Rendered from the post's stored template inputs,
 * so the image always matches the approved post exactly.
 *   /api/images/<postId>.jpg  (Instagram, Facebook, TikTok)  /api/images/<postId>.png
 * Published posts and kits are public. Anything else (a draft, a post waiting for the owner or about
 * to publish) needs the signature Buna adds to its own links (`?s=`, see image-url.ts).
 */
const PUBLIC_STATUSES = new Set(["PUBLISHED", "KIT"]);

export async function GET(req: Request, ctx: { params: Promise<{ file: string }> }): Promise<Response> {
  const { file } = await ctx.params;
  const parsed = z.string().regex(/^[a-z0-9]{10,40}\.(jpg|png)$/i).safeParse(file);
  if (!parsed.success) return new Response("Not found", { status: 404 });
  const m = /^([a-z0-9]{10,40})\.(jpg|png)$/i.exec(parsed.data)!;
  const post = await db.post.findUnique({ where: { id: m[1] }, select: { image: true, status: true } });
  if (!post?.image || post.status === "SKIPPED") return new Response("Not found", { status: 404 });
  const isPublic = PUBLIC_STATUSES.has(post.status);
  if (!isPublic && !validImageSignature(m[1], new URL(req.url).searchParams.get("s"))) return new Response("Not found", { status: 404 });
  try {
    const spec = post.image as unknown as ImageSpec;
    const body = m[2] === "jpg" ? await renderJpeg(spec) : await renderPng(spec);
    return new Response(new Uint8Array(body), {
      headers: { "content-type": m[2] === "jpg" ? "image/jpeg" : "image/png", "cache-control": isPublic ? "public, max-age=3600" : "private, max-age=60" },
    });
  } catch (e) {
    log.error("images.render_failed", { error: e });
    return new Response("Render failed", { status: 500 });
  }
}
