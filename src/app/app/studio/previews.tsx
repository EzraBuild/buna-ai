import { Bookmark, Heart, MessageCircle, Music2, Send, Share2, ThumbsUp } from "lucide-react";
import { BeanMark } from "@/components/brand";
import type { Post } from "@/generated/prisma/client";
import { postImagePath } from "@/lib/content/image-url";
import { addisParts } from "@/lib/time";

/** The post's time as Telegram shows it (24-hour, café time). */
const hhmm = (d: Date) => {
  const p = addisParts(d);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
};

/**
 * Realistic previews of how each platform shows the post. They are faithful approximations
 * (layout, crop, caption truncation), drawn in Buna's own components, not the platforms' code.
 */

type P = Pick<Post, "id" | "caption" | "language" | "platform" | "image" | "filmingBrief" | "scheduledAt"> & { status?: string };
const am = (t: string) => (/[ሀ-፿]/.test(t) ? "am" : undefined);

function Img({ post, ratio }: { post: P; ratio: string }) {
  // A skipped post never went out, and /api/images doesn't serve it.
  if (!post.image || post.status === "SKIPPED")
    return <div className="grid place-items-center bg-secondary text-xs text-muted-foreground" style={{ aspectRatio: ratio }}>{post.image ? "Not posted, so no image" : "No image"}</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={postImagePath(post.id, "png")} alt="Post image rendered by the Designer" className="w-full object-cover" style={{ aspectRatio: ratio }} loading="lazy" />;
}

function Caption({ text, lines = 4, className = "" }: { text: string; lines?: number; className?: string }) {
  return (
    <p lang={am(text)} className={`whitespace-pre-wrap break-words ${className}`} style={{ display: "-webkit-box", WebkitLineClamp: lines, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
      {text}
    </p>
  );
}

export function FacebookPreview({ post, page }: { post: P; page: string }) {
  return (
    <figure className="overflow-hidden rounded-xl border border-[#dadde1] bg-white text-[#050505] shadow-sm" aria-label="Facebook preview">
      <div className="flex items-center gap-2 p-3">
        <div className="grid size-9 place-items-center rounded-full bg-[#2a1a12] text-[#f1e6d6]"><BeanMark className="size-5" title="" /></div>
        <div className="leading-tight">
          <div className="text-[13px] font-semibold">{page}</div>
          <div className="text-[11px] text-[#65676b]">Just now · 🌐</div>
        </div>
      </div>
      <Caption text={post.caption} lines={4} className="px-3 pb-2 text-[13px] leading-snug" />
      <Img post={post} ratio="4 / 5" />
      <div className="flex justify-around border-t border-[#dadde1] py-1.5 text-[12px] font-medium text-[#65676b]">
        <span className="inline-flex items-center gap-1"><ThumbsUp className="size-4" aria-hidden /> Like</span>
        <span className="inline-flex items-center gap-1"><MessageCircle className="size-4" aria-hidden /> Comment</span>
        <span className="inline-flex items-center gap-1"><Share2 className="size-4" aria-hidden /> Share</span>
      </div>
    </figure>
  );
}

export function InstagramPreview({ post, handle }: { post: P; handle: string }) {
  return (
    <figure className="overflow-hidden rounded-xl border border-[#dbdbdb] bg-white text-[#000] shadow-sm" aria-label="Instagram preview">
      <div className="flex items-center gap-2 px-3 py-2">
        <div className="rounded-full bg-gradient-to-tr from-[#feda75] via-[#d62976] to-[#4f5bd5] p-[2px]">
          <div className="grid size-7 place-items-center rounded-full bg-[#2a1a12] text-[#f1e6d6]"><BeanMark className="size-4" title="" /></div>
        </div>
        <span className="text-[13px] font-semibold">{handle}</span>
      </div>
      <Img post={post} ratio="4 / 5" />
      <div className="flex items-center gap-3 px-3 pt-2">
        <Heart className="size-5" aria-hidden />
        <MessageCircle className="size-5" aria-hidden />
        <Send className="size-5" aria-hidden />
        <Bookmark className="ml-auto size-5" aria-hidden />
      </div>
      <div className="px-3 pb-3 pt-1 text-[13px] leading-snug">
        <span className="font-semibold">{handle} </span>
        <Caption text={post.caption} lines={3} className="inline" />
      </div>
    </figure>
  );
}

export function TikTokPreview({ post, handle }: { post: P; handle: string }) {
  const brief = post.filmingBrief as { hook: string; shots: { shot: string; seconds: number }[]; codeWord: string | null } | null;
  return (
    <figure className="relative mx-auto w-full max-w-[260px] overflow-hidden rounded-[1.6rem] border-[5px] border-black bg-black text-white shadow-sm" aria-label="TikTok preview">
      {post.image ? <Img post={post} ratio="9 / 16" /> : <div className="grid aspect-[9/16] place-items-center bg-neutral-900 p-4 text-center text-xs text-neutral-300">{brief ? `🎬 ${brief.hook}` : "Video filmed by the owner"}</div>}
      <div className="absolute right-2 bottom-24 flex flex-col items-center gap-3 text-[10px]">
        <Heart className="size-6" aria-hidden />
        <MessageCircle className="size-6" aria-hidden />
        <Share2 className="size-6" aria-hidden />
      </div>
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-3 pt-10 text-[12px] leading-snug">
        <div className="font-semibold">@{handle}</div>
        <Caption text={post.caption} lines={3} />
        <div className="mt-1 flex items-center gap-1 text-[11px] text-neutral-300"><Music2 className="size-3" aria-hidden /> Add a sound in TikTok before publishing</div>
      </div>
      <div className="absolute top-2 left-2 rounded-full bg-black/60 px-2 py-0.5 text-[10px]">{post.status === "PUBLISHED" ? "Sent to TikTok" : "Goes to your TikTok inbox as a draft"}</div>
    </figure>
  );
}

export function TelegramPreview({ post, channel }: { post: P; channel: string }) {
  const offer = /2-for-1|% off|Free |2 በ1|ቅናሽ|በነጻ/.test(post.caption);
  return (
    <figure className="overflow-hidden border border-line bg-muted p-3" aria-label="Telegram channel preview">
      <div className="mb-2 text-center text-[11px] font-medium text-muted-foreground">{channel}</div>
      <div className="max-w-[95%] overflow-hidden rounded-[14px] rounded-bl-[4px] border border-line bg-card">
        <Img post={post} ratio="4 / 5" />
        <Caption text={post.caption} lines={8} className="px-3 pt-2 text-[13px] leading-snug text-card-foreground" />
        <div className="px-3 pb-1.5 text-right text-[10px] text-muted-foreground">{hhmm(post.scheduledAt)}</div>
      </div>
      {offer && <div className="mt-1 max-w-[95%] rounded-[8px] border border-line bg-card py-1.5 text-center text-[13px] font-medium text-info">{post.language === "am" ? "ኮዴን ስጠኝ" : "Get my code"}</div>}
    </figure>
  );
}
