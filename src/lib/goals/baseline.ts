import { db } from "@/lib/db";
import type { Business } from "@/generated/prisma/client";
import { refreshAudience, type RecentPost } from "@/lib/platforms/audience";
import type { Audience } from "@/lib/goals/feasibility";

export type Baseline = {
  dailyCustomers: number | null;
  audience: Audience;
  recentPosts: RecentPost[];
  sources: string[];
  failures: string[];
  isEstimate: boolean; // true until two weeks of real data replace the owner's estimate
  realDays: number;
  readAt: string;
};

/** The starting point: the owner's estimate plus what Buna can read from the café's accounts. */
export async function readBaseline(business: Business, dailyCustomersEstimate: number | null): Promise<Baseline> {
  const a = await refreshAudience(business);
  const realDays = await db.dailyStat.count({ where: { businessId: business.id, customers: { not: null } } });
  return {
    dailyCustomers: dailyCustomersEstimate,
    audience: a.audience,
    recentPosts: a.recentPosts.slice(0, 10),
    sources: [...(dailyCustomersEstimate !== null ? [`Owner's estimate: ${dailyCustomersEstimate} customers a day in the window`] : []), ...a.sources],
    failures: a.failures,
    isEstimate: realDays < 14,
    realDays,
    readAt: new Date().toISOString(),
  };
}
