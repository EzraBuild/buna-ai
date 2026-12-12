import Link from "next/link";
import { ArrowUpRight, Handshake } from "lucide-react";
import { requireAccess } from "@/lib/access";
import { Badge, ButtonLink, Card, Corners, Empty, Notice, PageHeader, buttonClass } from "@/components/base";
import { StatusPill } from "@/components/charts";
import { Columns, Progress, ProgressChart, Sparkline } from "@/components/viz";
import { RunButton } from "@/components/client";
import { PlatformGlyph } from "@/components/platform-glyph";
import { decide, postDecision, dismissAlert } from "./actions";
import { computeForecast } from "@/lib/analytics/metrics";
import { addisParts, addisStartOfDay, businessNow, dayTimeLabel, shortDate, weekdayName, MS_DAY } from "@/lib/time";
import { birr } from "@/lib/money";
import { ActivityFeed, FeedHeader } from "./activity";
import { codeTotals, dailyRedemptions, goalBudget, goalTrend } from "./data";

/** A stat tile: a label, one number, a line of context, and an optional trend. */
function Tile({ label, value, unit, foot, href, trend, children }: { label: string; value: React.ReactNode; unit?: React.ReactNode; foot?: React.ReactNode; href?: string; trend?: React.ReactNode; children?: React.ReactNode }) {
  const body = (
    <div className="relative flex h-full min-w-0 flex-col border border-line bg-card p-5 transition-colors group-hover:border-line-strong">
      <Corners />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-muted-foreground">{label}</span>
        {href && <ArrowUpRight className="size-4 text-dim transition-colors group-hover:text-foreground" aria-hidden />}
      </div>
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="text-[32px] leading-none font-semibold tracking-tight">{value}</span>
          {unit && <span className="truncate text-sm text-muted-foreground">{unit}</span>}
        </div>
        {trend}
      </div>
      {children}
      {foot && <div className="mt-3 text-[13px] text-muted-foreground">{foot}</div>}
    </div>
  );
  return href ? (
    <Link href={href} className="group block min-w-0" aria-label={label}>
      {body}
    </Link>
  ) : (
    <div className="min-w-0">{body}</div>
  );
}

const greeting = (hour: number) => (hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");

export default async function Today() {
  const { business, canEdit, tdb } = await requireAccess();
  const now = businessNow(business);
  const p = addisParts(now);
  const dayStart = addisStartOfDay(now);
  const dayEnd = new Date(dayStart.getTime() + MS_DAY);
  const [alerts, menuCount, goal, approvals, reviewPosts, todayPosts, claimedToday, redeemedToday, handoffs, bookings, daily] = await Promise.all([
    tdb.alert.findMany({ where: { businessId: business.id, resolvedAt: null }, orderBy: { createdAt: "desc" }, take: 6 }),
    tdb.menuItem.count({ where: { businessId: business.id } }),
    tdb.goal.findFirst({ where: { businessId: business.id, status: { in: ["HIRING", "PLANNING", "ACTIVE", "REVIEW"] } }, orderBy: { createdAt: "desc" } }),
    tdb.approval.findMany({ where: { businessId: business.id, status: "PENDING" }, orderBy: { expiresAt: "asc" } }),
    tdb.post.findMany({ where: { businessId: business.id, status: "PENDING_APPROVAL" }, orderBy: { scheduledAt: "asc" } }),
    tdb.post.findMany({ where: { businessId: business.id, scheduledAt: { gte: dayStart, lt: dayEnd }, status: { notIn: ["SKIPPED"] } }, orderBy: { scheduledAt: "asc" } }),
    tdb.code.count({ where: { businessId: business.id, issuedAt: { gte: dayStart, lt: dayEnd } } }),
    tdb.redemption.count({ where: { businessId: business.id, createdAt: { gte: dayStart, lt: dayEnd } } }),
    tdb.conversation.count({ where: { businessId: business.id, status: "HANDED_OFF" } }),
    tdb.booking.count({ where: { businessId: business.id, status: "REQUESTED" } }),
    dailyRedemptions(business.id, now, 14),
  ]);
  const active = goal?.status === "ACTIVE" || goal?.status === "REVIEW";
  const [f, budget, codes, trend] = await Promise.all([active && goal ? computeForecast(business, goal) : null, goalBudget(active ? goal : null), codeTotals(business.id, active ? goal?.agreedAt ?? null : null), active && goal ? goalTrend(goal, now) : null]);
  const week = daily.slice(-7).reduce((n, d) => n + d.v, 0);
  const lastWeek = daily.slice(0, 7).reduce((n, d) => n + d.v, 0);
  const weekDelta = week - lastWeek;
  const groups = new Map<string, (typeof reviewPosts)[number][]>();
  for (const x of reviewPosts) groups.set(x.groupId, [...(groups.get(x.groupId) ?? []), x]);
  const published = todayPosts.filter((x) => x.status === "PUBLISHED").length;
  const todayGroups = new Set(todayPosts.map((x) => x.groupId)).size;
  const redeemRate = codes.claimed ? Math.round((codes.redeemed / codes.claimed) * 100) : 0;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <PageHeader
        title={`${greeting(p.hour)}`}
        subtitle={goal?.status === "ACTIVE" && goal.jobText ? <>Buna is working on: <span className="text-foreground">{goal.jobText}</span></> : `${weekdayName(now)} ${shortDate(now)} · ${business.name}`}
        action={goal && <ButtonLink href="/app/goal" variant="secondary">Goal & plan</ButtonLink>}
      />

      {business.paused && <Notice tone="warn">Buna is paused: nothing is published or sent to customers. Send /resume in Telegram to continue.</Notice>}
      {alerts.length > 0 && (
        <div className="space-y-2">
          {alerts.map((a) => (
            <div key={a.id} className="flex items-start gap-2">
              <Notice tone={a.severity === "critical" ? "bad" : a.severity === "warning" ? "warn" : "info"} className="flex-1">
                {a.message}
              </Notice>
              {canEdit && <RunButton run={dismissAlert.bind(null, a.id)} label="Dismiss" />}
            </div>
          ))}
        </div>
      )}

      {(menuCount === 0 || !goal) && (
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0 max-w-2xl">
              <div className="text-[13px] font-medium text-crema">{menuCount === 0 ? "Step 1 of 2" : "Step 2 of 2"}</div>
              <h2 className="mt-1 text-xl tracking-tight">{menuCount === 0 ? "Add your menu, then hire Buna" : "Buna is ready for its first goal"}</h2>
              <p className="mt-1.5 text-[14px] text-muted-foreground">
                {menuCount === 0 ? "Prices always come from your menu, never from the AI. Import it from a photo or text in Setup." : "Tell Buna what you want in your own words, like a new hire. It agrees how to measure it with you before it writes a plan."}
              </p>
            </div>
            {menuCount === 0 ? (
              <ButtonLink href="/app/setup">Go to Setup</ButtonLink>
            ) : (
              canEdit && (
                <ButtonLink href="/app/hire" variant="accent">
                  <Handshake className="size-4" aria-hidden /> Hire Buna
                </ButtonLink>
              )
            )}
          </div>
        </Card>
      )}

      <section aria-label="Key numbers" className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <Tile
          label="Goal progress"
          href="/app/goal"
          value={f && goal?.target ? f.progress : "-"}
          unit={f && goal?.target ? `of ${goal.target} customers` : undefined}
          foot={f && goal?.deadline ? <>{Math.round(f.probability * 100)}% likely by {shortDate(goal.deadline)}</> : goal ? (goal.status === "HIRING" ? "Hiring chat in progress" : goal.status === "PLANNING" ? "The plan is waiting for your OK" : goal.status.toLowerCase()) : "No goal yet"}
          trend={f ? <StatusPill status={f.status} /> : undefined}
        >
          {f && goal?.target ? <Progress value={f.progress} max={goal.target} className="mt-4" label={`${f.progress} of ${goal.target} customers`} /> : null}
        </Tile>
        <Tile
          label="Customers this week"
          href="/app/results"
          value={week}
          unit="redeemed"
          foot={lastWeek || week ? <>{weekDelta >= 0 ? "+" : ""}{weekDelta} vs the week before</> : "Codes redeemed at your counter"}
          trend={<Sparkline values={daily.map((d) => d.v)} label={`Customers per day, last 14 days: ${daily.map((d) => d.v).join(", ")}`} />}
        />
        <Tile
          label="Codes claimed → redeemed"
          href="/app/results"
          value={`${redeemRate}%`}
          unit={`${codes.redeemed} of ${codes.claimed}`}
          foot={<>+{claimedToday} claimed and +{redeemedToday} redeemed today</>}
        />
        <Tile
          label="Discount budget"
          href="/app/goal"
          value={budget ? Math.round(budget.spent / 100).toLocaleString("en-US") : "-"}
          unit={budget ? `of ${birr(budget.budget)} spent` : undefined}
          foot={budget ? <>{birr(Math.max(0, budget.budget - budget.committed))} not yet committed</> : "Set with the goal"}
        >
          {budget ? <Progress value={budget.spent} max={budget.budget} className="mt-4" label={`${birr(budget.spent)} spent of ${birr(budget.budget)}`} /> : null}
        </Tile>
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-3">
        <div className="min-w-0 space-y-5 xl:col-span-2">
            <Card title="Progress toward the goal" description={goal?.target && goal.deadline ? `${goal.target} extra customers by ${shortDate(goal.deadline)}, counted by codes redeemed in the goal's hours.` : undefined}>
              {trend && goal?.target ? (
                <ProgressChart actual={trend.points} target={goal.target} start={trend.start} deadline={trend.deadline} forecast={f?.expectedAtDeadline ?? null} />
              ) : (
                <Empty title="No goal running yet">Once you approve a plan, customers redeemed toward the goal show up here day by day, with the pace that reaches the target.</Empty>
              )}
            </Card>
            <Card title="Customers per day" description="Codes redeemed at the counter, last 14 days">
              {daily.some((d) => d.v > 0) ? <Columns data={daily.map((d) => ({ label: d.label, v: d.v }))} label="Customers per day" /> : <Empty title="No redemptions yet">Each code your staff redeem at the counter shows up here.</Empty>}
            </Card>
            <Card title="Posts to review" description={groups.size ? `${groups.size} waiting · ${todayGroups} planned today, ${published} out` : `${todayGroups} planned today, ${published} out`} flush action={<Link href="/app/studio" className="text-[13px] text-muted-foreground hover:text-foreground">Post studio →</Link>}>
              {groups.size === 0 ? (
                <p className="px-5 py-6 text-[14px] text-muted-foreground">No drafts waiting.{business.autonomyLevel >= 2 ? " At this level posts go out on time unless you edit or skip them." : ""}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {[...groups.entries()].slice(0, 6).map(([gid, ps]) => (
                    <li key={gid} className="flex flex-wrap items-center gap-3 px-5 py-3 text-[13px]">
                      <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{dayTimeLabel(ps[0].scheduledAt)}</span>
                      <span className="flex shrink-0 items-center gap-1.5 text-muted-foreground">
                        {ps.map((x) => (
                          <PlatformGlyph key={x.id} platform={x.platform} className="size-4" />
                        ))}
                      </span>
                      <span lang={ps[0].language} className="min-w-0 flex-1 truncate">
                        {ps[0].caption}
                      </span>
                      <span className="flex gap-2">
                        <RunButton run={postDecision.bind(null, gid, "approve")} label="Approve" disabled={!canEdit} />
                        <RunButton run={postDecision.bind(null, gid, "skip")} label="Skip" disabled={!canEdit} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
        </div>
        <div className="min-w-0 space-y-5">
            <Card id="approvals" title="Needs you" description={approvals.length ? `${approvals.length} ${approvals.length === 1 ? "decision" : "decisions"} waiting` : "Buna asks only about what matters, like a new discount."} flush>
              {approvals.length === 0 ? (
                <p className="px-5 py-6 text-[14px] text-muted-foreground">You&apos;re all caught up.{handoffs + bookings > 0 ? ` ${handoffs} customer messages and ${bookings} bookings are waiting in Customers.` : ""}</p>
              ) : (
                <ul className="divide-y divide-line">
                  {approvals.map((a) => (
                    <li key={a.id} className="space-y-3 px-5 py-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-semibold">{a.title}</span>
                          {a.costCents ? <Badge tone="brand">up to {birr(a.costCents)}</Badge> : null}
                        </div>
                        <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-[13px] text-muted-foreground">{a.summary.trim()}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <RunButton run={decide.bind(null, a.id, "approve")} label="Approve" className={buttonClass.accent} disabled={!canEdit} />
                        <RunButton run={decide.bind(null, a.id, "reject")} label="No" className={buttonClass.secondary} disabled={!canEdit} />
                        <span className="text-xs text-muted-foreground">until {dayTimeLabel(a.expiresAt)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <section className="relative min-w-0 border border-line bg-card" aria-label="What Buna did">
          <Corners />
              <FeedHeader />
              <div className="max-h-[420px] overflow-y-auto">
                <ActivityFeed businessId={business.id} limit={14} />
              </div>
              <Link href="/app/agents" className="block border-t border-line px-5 py-3 text-[13px] text-muted-foreground hover:text-foreground">
                Every step each agent took →
              </Link>
            </section>
        </div>
      </div>
    </div>
  );
}
