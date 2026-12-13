import { requireAccess } from "@/lib/access";
import { Badge, Card, Empty, PageHeader, buttonClass } from "@/components/base";
import { Clapperboard, ImageIcon } from "lucide-react";
import { FacebookPreview, InstagramPreview, TelegramPreview, TikTokPreview } from "./previews";
import { EditPostForm, RunButton } from "@/components/client";
import { postDecision } from "../actions";
import { businessNow, dayTimeLabel, shortDate } from "@/lib/time";
import type { Post } from "@/generated/prisma/client";

export const metadata = { title: "Post studio" };

const platformName = (p: string) => (p === "TIKTOK" ? "TikTok" : p.charAt(0) + p.slice(1).toLowerCase());
const tone = (s: string) => (s === "PUBLISHED" ? "good" : s === "PENDING_APPROVAL" ? "warn" : s === "FAILED" || s === "PAUSED" ? "bad" : s === "KIT" ? "info" : "neutral");

/** What happens to a post waiting for the owner, at the café's autonomy level (see jobPublishPost). */
function waitingNote(level: number): string {
  return level >= 2 ? "Waiting for your OK. At level 2 it goes out on time unless you edit or skip it." : "Waiting for your OK. It goes out only after you approve it.";
}

function Group({ posts, canEdit, names, level }: { posts: Post[]; canEdit: boolean; names: { page: string; handle: string; channel: string }; level: number }) {
  const first = posts[0];
  const pending = posts.some((p) => p.status === "PENDING_APPROVAL");
  const order = ["TELEGRAM", "FACEBOOK", "INSTAGRAM", "TIKTOK"];
  const sorted = [...posts].sort((a, b) => order.indexOf(a.platform) - order.indexOf(b.platform));
  return (
    <Card
      className={posts.length >= 2 ? "h-full md:col-span-2" : "h-full"}
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span>{dayTimeLabel(first.scheduledAt)}, {shortDate(first.scheduledAt)}</span>
          <Badge>{first.postType.toLowerCase().replace(/_/g, " ")}</Badge>
          <Badge tone={first.language === "am" ? "brand" : "neutral"}>{first.language === "am" ? "አማርኛ" : "English"}</Badge>
          {first.edited && <Badge tone="info">edited by you</Badge>}
        </span>
      }
      description={pending ? waitingNote(level) : undefined}
      action={
        pending && (
          <span className="flex flex-wrap items-start gap-2">
            <RunButton run={postDecision.bind(null, first.groupId, "approve")} label="Approve" className={buttonClass.accent} disabled={!canEdit} />
            <RunButton run={postDecision.bind(null, first.groupId, "skip")} label="Skip" className={buttonClass.secondary} disabled={!canEdit} />
            <EditPostForm groupId={first.groupId} initial={first.caption} disabled={!canEdit} />
          </span>
        )
      }
    >
      <div className={`grid items-start gap-4 ${posts.length >= 2 ? "sm:grid-cols-2" : ""} ${posts.length >= 3 ? "2xl:grid-cols-4" : ""}`}>
        {sorted.map((p) => {
          const brief = p.filmingBrief as { hook: string; shots: { shot: string; seconds: number }[]; codeWord: string | null } | null;
          return (
            <div key={p.id} className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold">{platformName(p.platform)}</span>
                <Badge tone={tone(p.status)}>{statusLabel(p.status)}</Badge>
              </div>
              {p.platform === "FACEBOOK" && <FacebookPreview post={p} page={names.page} />}
              {p.platform === "INSTAGRAM" && <InstagramPreview post={p} handle={names.handle} />}
              {p.platform === "TIKTOK" && <TikTokPreview post={p} handle={names.handle} />}
              {p.platform === "TELEGRAM" && <TelegramPreview post={p} channel={names.channel} />}
              {brief && (
                <div className="rounded-xl border border-border bg-secondary/50 p-3 text-xs">
                  <div className="mb-1 flex items-center gap-1 font-semibold"><Clapperboard className="size-3.5" aria-hidden /> Filming brief</div>
                  <div>Hook: {brief.hook}</div>
                  <ol className="mt-1 list-inside list-decimal space-y-0.5">
                    {brief.shots.map((s, i) => (
                      <li key={i}>{s.shot} ({s.seconds}s)</li>
                    ))}
                  </ol>
                  {brief.codeWord && <div className="mt-1">Code word staff accept: <span className="font-mono font-semibold">{brief.codeWord}</span></div>}
                </div>
              )}
              {p.lastError && p.status !== "PUBLISHED" && <p className="text-xs text-bad">{p.lastError}</p>}
              {p.externalUrl && (
                <a href={p.externalUrl} target="_blank" rel="noreferrer" className="text-xs font-medium text-roast underline">
                  View on {platformName(p.platform)}
                </a>
              )}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground" title="Prices and the offer were filled in by code from the menu and the approved offer.">
        Written by {first.promptVersion ?? "you"} · prices filled in by code
      </p>
    </Card>
  );
}

const statusLabel = (s: string) =>
  ({ PENDING_APPROVAL: "needs your OK", APPROVED: "scheduled", PUBLISHED: "published", PUBLISHING: "publishing", KIT: "post by hand", SKIPPED: "skipped", PAUSED: "paused", FAILED: "failed", DRAFT: "draft" })[s] ?? s.toLowerCase();

export default async function Studio() {
  const { business, canEdit, tdb } = await requireAccess();
  const accounts = await tdb.platformAccount.findMany({ where: { businessId: business.id } });
  const ig = accounts.find((a) => a.platform === "INSTAGRAM")?.displayName?.replace(/^@/, "");
  const names = {
    page: accounts.find((a) => a.platform === "FACEBOOK")?.displayName ?? business.name,
    handle: ig ?? business.slug.replace(/-/g, "_"),
    channel: business.telegramChannelTitle ?? business.name,
  };
  const [upcomingPosts, recentPosts] = await Promise.all([
    tdb.post.findMany({ where: { businessId: business.id, status: { in: ["PENDING_APPROVAL", "APPROVED", "DRAFT", "PAUSED"] } }, orderBy: { scheduledAt: "asc" }, take: 120 }),
    tdb.post.findMany({ where: { businessId: business.id, status: { notIn: ["PENDING_APPROVAL", "APPROVED", "DRAFT", "PAUSED"] } }, orderBy: { scheduledAt: "desc" }, take: 60 }),
  ]);
  const posts = [...upcomingPosts, ...recentPosts.reverse()];
  const groups = new Map<string, Post[]>();
  for (const p of posts) groups.set(p.groupId, [...(groups.get(p.groupId) ?? []), p]);
  const all = [...groups.values()];
  const now = businessNow(business).getTime();
  // Waiting for the owner or about to go out shows here even past its slot (the publish job skips an
  // unapproved post three hours late). A paused or draft post past its slot never goes out: it's history.
  const open = (p: Post) => p.status === "PENDING_APPROVAL" || p.status === "APPROVED" || ((p.status === "DRAFT" || p.status === "PAUSED") && p.scheduledAt.getTime() >= now - 3_600_000);
  const upcoming = all.filter((g) => g.some(open));
  const done = all.filter((g) => !upcoming.includes(g)).reverse();
  return (
    <div className="space-y-5">
      <PageHeader title="Post studio" subtitle={`${upcoming.length} upcoming`} info="Each platform's version side by side, as it will look there. Prices and offers are filled in by code from the menu, never by the model." />
      {upcoming.length === 0 && done.length === 0 && (
        <Empty title="No posts yet" icon={<ImageIcon className="size-5" aria-hidden />}>
          Once the plan is approved, the Copywriter and Designer prepare each post a day ahead, for every platform you use.
        </Empty>
      )}
      {upcoming.length > 0 && <h2 className="label-mono">Upcoming · {upcoming.length}</h2>}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {upcoming.map((g) => (
        <Group key={g[0].groupId} posts={g} canEdit={canEdit} names={names} level={business.autonomyLevel} />
      ))}
      </div>
      {done.length > 0 && <h2 className="label-mono pt-2">Recent · {done.length > 12 ? "latest 12" : done.length}</h2>}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      {done.slice(0, 12).map((g) => (
        <Group key={g[0].groupId} posts={g} canEdit={canEdit} names={names} level={business.autonomyLevel} />
      ))}
      </div>
    </div>
  );
}
