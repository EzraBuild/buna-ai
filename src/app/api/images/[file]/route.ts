import { z } from "zod";
import { db } from "@/lib/db";
import { renderJpeg, renderPng, type ImageSpec } from "@/lib/content/render";
import { log } from "@/lib/log";

export const maxDuration = 30;

/**
 * Public post images (Meta and TikTok pull them by URL). Rendered from the post's stored
 * template inputs, so the image always matches the approved post exactly.
 *   /api/images/<postId>.jpg  (Instagram, Facebook, TikTok)  /api/images/<postId>.png
 */
export async function GET(_req: Request, ctx: { params: Promise<{ file: string }> }): Promise<Response> {
  const { file } = await ctx.params;
  const parsed = z.string().regex(/^[a-z0-9]{10,40}\.(jpg|png)$/i).safeParse(file);
  if (!parsed.success) return new Response("Not found", { status: 404 });
  const m = /^([a-z0-9]{10,40})\.(jpg|png)$/i.exec(parsed.data)!;
  const post = await db.post.findUnique({ where: { id: m[1] }, select: { image: true, status: true } });
  if (!post?.image || post.status === "SKIPPED") return new Response("Not found", { status: 404 });
  try {
    const spec = post.image as unknown as ImageSpec;
    const body = m[2] === "jpg" ? await renderJpeg(spec) : await renderPng(spec);
    return new Response(new Uint8Array(body), {
      headers: { "content-type": m[2] === "jpg" ? "image/jpeg" : "image/png", "cache-control": "public, max-age=3600" },
    });
  } catch (e) {
    log.error("images.render_failed", { error: e });
    return new Response("Render failed", { status: 500 });
  }
}
