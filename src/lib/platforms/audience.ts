import { db } from "@/lib/db";
import type { Business } from "@/generated/prisma/client";
import { tg } from "@/lib/telegram/api";
import type { Audience } from "@/lib/goals/feasibility";

export type RecentPost = { platform: string; text: string; reactions: number; comments: number; at: string };

/**
 * Follower counts and recent posts for the baseline. Telegram's member count comes from the
 * Bot API; Facebook and Instagram from Meta's Graph API when connected (src/lib/platforms/meta.ts).
 * Each source that fails is recorded, never silently treated as zero.
 */
export async function refreshAudience(business: Business): Promise<{ audience: Audience; recentPosts: RecentPost[]; sources: string[]; failures: string[] }> {
  const sources: string[] = [];
  const failures: string[] = [];
  const recentPosts: RecentPost[] = [];

  if (business.telegramChannelId) {
    try {
      const count = await tg<number>("getChatMemberCount", { chat_id: business.telegramChannelId });
      await db.platformAccount.updateMany({ where: { businessId: business.id, platform: "TELEGRAM" }, data: { followers: count } });
      sources.push(`Telegram channel: ${count} members`);
    } catch (e) {
      failures.push(`Telegram member count: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  try {
    const { readMetaBaseline } = await import("@/lib/platforms/meta");
    const meta = await readMetaBaseline(business);
    sources.push(...meta.sources);
    failures.push(...meta.failures);
    recentPosts.push(...meta.recentPosts);
  } catch (e) {
    failures.push(`Meta: ${e instanceof Error ? e.message : String(e)}`);
  }

  const accounts = await db.platformAccount.findMany({ where: { businessId: business.id } });
  const followers = (p: string) => {
    const a = accounts.find((x) => x.platform === p);
    return a && (a.status === "CONNECTED" || a.status === "KIT_ONLY") ? (a.followers ?? null) : null;
  };
  return {
    audience: { TELEGRAM: followers("TELEGRAM"), FACEBOOK: followers("FACEBOOK"), INSTAGRAM: followers("INSTAGRAM"), TIKTOK: followers("TIKTOK") },
    recentPosts,
    sources,
    failures,
  };
}
