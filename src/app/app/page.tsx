import Link from "next/link";
import { ArrowUpRight, Handshake } from "lucide-react";
import { requireAccess } from "@/lib/access";
import { Badge, ButtonLink, Card, Corners, Empty, Notice, PageHeader, buttonClass } from "@/components/base";
import { Heatmap, Meter, StatusPill } from "@/components/charts";
import { RunButton } from "@/components/client";
import { PlatformGlyph } from "@/components/platform-glyph";
import { decide, postDecision, dismissAlert } from "./actions";
import { computeForecast } from "@/lib/analytics/metrics";
import { addisParts, addisStartOfDay, businessNow, clockLabel, dayTimeLabel, shortDate, weekdayName, MS_DAY } from "@/lib/time";
import { birr } from "@/lib/money";
import { ActivityFeed, FeedHeader } from "./activity";
import { PlanTimeline } from "./plan-timeline";
import { codeTotals, goalBudget, goalWindow, redemptionHeatmap } from "./data";

function Kpi({ label, children, foot, href }: { label: string; children: React.ReactNode; foot?: React.ReactNode; href?: string }) {
  return (
    <div className="hatch relative flex min-w-0 flex-col bg-card p-4">
      <Corners />
      <div className="flex items-center justify-between">
        <span className="label-mono">{label}</span>
        {href && (
          <Link href={href} className="text-dim transition-colors hover:text-foreground" aria-label={`Open ${label.toLowerCase()}`}>
            <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
      <div className="mt-3 flex-1">{children}</div>
      {foot && <div className="mt-3 text-xs text-muted-foreground">{foot}</div>}
    </div>
  );
}

export default async function Today() {
  const { business, canEdit, tdb } = await requireAccess();
  const now = businessNow(business);
  const p = addisParts(now);
  const dayStart = addisStartOfDay(now);
  const dayEnd = new Date(dayStart.getTime() + MS_DAY);
  const [alerts, menuCount, goal, approvals, reviewPosts, todayPosts, claimedToday, redeemedToday, handoffs, bookings, heat] = await Promise.all([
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
    redemptionHeatmap(business.id, now),
  ]);
  const active = goal?.status === "ACTIVE" || goal?.status === "REVIEW";
  const [f, budget, codes] = await Promise.all([active && goal ? computeForecast(business, goal) : null, goalBudget(active ? goal : null), codeTotals(business.id, active ? goal?.agreedAt ?? null : null)]);
  const groups = new Map<string, (typeof reviewPosts)[number][]>();
  for (const x of reviewPosts) groups.set(x.groupId, [...(groups.get(x.groupId) ?? []), x]);
  const published = todayPosts.filter((x) => x.status === "PUBLISHED").length;
  const todayGroups = new Set(todayPosts.map((x) => x.groupId)).size;
  const redeemRate = codes.claimed ? Math.round((codes.redeemed / codes.claimed) * 100) : 0;

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={`${business.name} · ${weekdayName(now)} ${shortDate(now)} · ${clockLabel(p.hour, p.minute)}`}
        title="Today"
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
        <Card className="p-0" flush>
          <div className="grid gap-0 md:grid-cols-[1fr_auto]">
            <div className="p-5">
              <div className="label-mono mb-2">{menuCount === 0 ? "Step 1 of 2" : "Step 2 of 2"}</div>
              <h2 className="text-xl tracking-tight">
                {menuCount === 0 ? "Add your menu, then hire Buna." : "Buna is ready for a goal."}
                <span className="text-dim"> {menuCount === 0 ? "Prices come from it, never from the model." : "Brief it like a new hire."}</span>
              </h2>
              <p className="mt-2 max-w-xl text-[13px] text-muted-foreground">
                {menuCount === 0 ? "Import the menu from a photo or text in Setup and link your Telegram." : "Tell Buna what you want in your own words, for example “My afternoons are empty. I want more people between 2 and 5.” It agrees the measure with you before it writes a plan."}
              </p>
            </div>
            <div className="flex items-center gap-2 border-line p-5 md:border-l">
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
          </div>
        </Card>
      )}

      {/* KPI row */}
      <section aria-label="Key numbers" className="grid gap-px border border-line bg-line sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Goal progress" href="/app/goal" foot={f && goal?.deadline ? <>{Math.round(f.probability * 100)}% likely · about {f.expectedAtDeadline} by {shortDate(goal.deadline)}</> : goal ? (goal.status === "HIRING" ? "Hiring chat in progress" : goal.status === "PLANNING" ? "Plan waiting for your OK" : goal.status.toLowerCase()) : "No goal yet"}>
          {f && goal?.target ? (
            <>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-[32px] leading-none font-medium tracking-tight tabular-nums">{f.progress}</span>
                <span className="font-mono text-sm text-dim">/ {goal.target}</span>
                <StatusPill status={f.status} className="ml-auto" />
              </div>
              <Meter value={f.progress} max={goal.target} accent className="mt-3" title={`${f.progress} of ${goal.target} customers redeemed`} />
            </>
          ) : (
            <span className="text-[32px] leading-none font-medium text-dim">-</span>
          )}
        </Kpi>
        <Kpi label="Codes claimed → redeemed" href="/app/results" foot={<>+{claimedToday} claimed, +{redeemedToday} redeemed today</>}>
          <div className="flex items-baseline gap-2">
            <span className="text-[32px] leading-none font-medium tracking-tight tabular-nums">{codes.redeemed}</span>
            <span className="font-mono text-sm text-dim">of {codes.claimed} claimed</span>
            <span className="ml-auto font-mono text-xs text-muted-foreground">{redeemRate}%</span>
          </div>
          <div className="mt-3 space-y-1.5">
            <Meter value={codes.claimed} max={Math.max(1, codes.claimed)} title={`${codes.claimed} claimed`} className="opacity-40" />
            <Meter value={codes.redeemed} max={Math.max(1, codes.claimed)} title={`${codes.redeemed} redeemed`} />
          </div>
        </Kpi>
        <Kpi label="Discount budget" href="/app/goal" foot={budget ? <>{birr(budget.committed - budget.spent)} committed to running offers · {birr(Math.max(0, budget.budget - budget.committed))} free</> : "Set with the goal"}>
          {budget ? (
            <>
              <div className="flex items-baseline gap-2">
                <span className="text-[32px] leading-none font-medium tracking-tight tabular-nums">{Math.round(budget.spent / 100).toLocaleString("en-US")}</span>
                <span className="font-mono text-sm text-dim">/ {birr(budget.budget)}</span>
              </div>
              <div className="relative mt-3 h-1.5 bg-faint" role="meter" aria-valuenow={budget.spent} aria-valuemin={0} aria-valuemax={budget.budget} aria-label={`${birr(budget.spent)} spent of ${birr(budget.budget)}`}>
                <div className="absolute inset-y-0 left-0 bg-foreground/30" style={{ width: `${Math.min(100, (budget.committed / budget.budget) * 100)}%` }} />
                <div className="absolute inset-y-0 left-0 bg-foreground" style={{ width: `${Math.min(100, (budget.spent / budget.budget) * 100)}%` }} />
              </div>
            </>
          ) : (
            <span className="text-[32px] leading-none font-medium text-dim">-</span>
          )}
        </Kpi>
        <Kpi label="Waiting for your OK" foot={approvals[0] ? <>Next decision by {dayTimeLabel(approvals[0].expiresAt)}</> : "Buna asks only about what matters"}>
          <div className="flex items-baseline gap-2">
            <span className={`text-[32px] leading-none font-medium tracking-tight tabular-nums ${approvals.length ? "text-crema" : ""}`}>{approvals.length}</span>
            <span className="font-mono text-sm text-dim">{approvals.length === 1 ? "decision" : "decisions"}</span>
            {approvals.length > 0 && (
              <a href="#approvals" className="ml-auto font-mono text-[11px] uppercase tracking-wider text-crema underline-offset-4 hover:underline">
                Review
              </a>
            )}
          </div>
          <div className="mt-3 font-mono text-[11px] text-dim">{handoffs + bookings > 0 ? `${handoffs} customer messages · ${bookings} bookings to confirm` : "No customers waiting on you"}</div>
        </Kpi>
      </section>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border border-line px-4 py-2 font-mono text-[11px] text-muted-foreground">
        <span className="label-mono">Today</span>
        <span>
          <span className="text-foreground">{todayGroups}</span> posts planned · <span className="text-foreground">{published}</span> out
        </span>
        <span>
          <span className="text-foreground">{claimedToday}</span> codes claimed
        </span>
        <span>
          <span className="text-foreground">{redeemedToday}</span> redeemed
        </span>
        <span>
          <span className="text-foreground">{handoffs + bookings}</span> customers waiting
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          {todayPosts.slice(0, 8).map((x) => (
            <PlatformGlyph key={x.id} platform={x.platform} className={`size-3.5 ${x.status === "PUBLISHED" ? "text-foreground" : "text-dim"}`} title={`${x.platform.toLowerCase()} · ${x.status.toLowerCase()}`} />
          ))}
        </span>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card label="Redemptions · last 28 days" title="When customers come in" description={goalWindow(goal) ? "The outlined cells are the goal's window: the slow hours Buna is filling." : undefined} className="xl:col-span-2" action={<span className="font-mono text-xs text-muted-foreground">{heat.total} redeemed</span>}>
          {heat.total === 0 ? (
            <Empty title="No redemptions yet">Each code staff redeem at the counter lands here by day and hour.</Empty>
          ) : (
            <Heatmap cells={heat.cells} highlight={goalWindow(goal)} />
          )}
        </Card>
        <section className="flex min-w-0 flex-col border border-line bg-card" aria-label="Live activity">
          <FeedHeader />
          <div className="max-h-[360px] flex-1 overflow-y-auto">
            <ActivityFeed businessId={business.id} limit={16} />
          </div>
          <Link href="/app/agents" className="border-t border-line px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-dim hover:text-foreground">
            All agent traces →
          </Link>
        </section>
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <Card id="approvals" label={`Waiting for your OK · ${approvals.length}`} title="Important decisions" className="xl:col-span-2" flush>
          {approvals.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-muted-foreground">Nothing important is waiting. Buna asks only about decisions that matter, like a new discount.</p>
          ) : (
            <ul className="divide-y divide-line">
              {approvals.map((a) => (
                <li key={a.id} className="grid gap-3 px-4 py-4 lg:grid-cols-[1fr_auto]">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">{a.title}</span>
                      <Badge tone={a.tier === "IMPORTANT" ? "warn" : "neutral"}>{a.tier.toLowerCase()}</Badge>
                      {a.costCents ? <span className="font-mono text-[11px] text-dim">up to {birr(a.costCents)}</span> : null}
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap text-[13px] text-muted-foreground">{a.summary.trim()}</p>
                    {a.why && <p className="mt-1 text-xs text-dim">Why: {a.why}</p>}
                  </div>
                  <div className="flex flex-col items-start gap-2 lg:items-end">
                    <div className="flex gap-2">
                      <RunButton run={decide.bind(null, a.id, "approve")} label="Approve" className={buttonClass.accent} disabled={!canEdit} />
                      <RunButton run={decide.bind(null, a.id, "reject")} label="No" className={buttonClass.secondary} disabled={!canEdit} />
                    </div>
                    <span className="font-mono text-[11px] text-dim">no answer by {dayTimeLabel(a.expiresAt)} → it won&apos;t run</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card label="Plan history" title="Every change, and why" flush action={goal && <Link href="/app/goal" className="font-mono text-[11px] uppercase tracking-wider text-dim hover:text-foreground">Goal & plan →</Link>}>
          {goal ? <PlanTimeline businessId={business.id} goalId={goal.id} limit={5} /> : <p className="px-4 py-6 text-[13px] text-muted-foreground">The plan and each change to it appear here.</p>}
        </Card>
      </div>

      <Card label={`Posts to review · ${groups.size}`} title="Drafts waiting" flush action={<Link href="/app/studio" className="font-mono text-[11px] uppercase tracking-wider text-dim hover:text-foreground">Post studio →</Link>}>
        {groups.size === 0 ? (
          <p className="px-4 py-6 text-[13px] text-muted-foreground">No posts waiting.{business.autonomyLevel >= 2 ? " At this level posts go out on time unless you edit or skip them, and they appear in the brief." : ""}</p>
        ) : (
          <ul className="divide-y divide-line">
            {[...groups.entries()].slice(0, 6).map(([gid, ps]) => (
              <li key={gid} className="grid items-center gap-2 px-4 py-2.5 text-[13px] md:grid-cols-[8rem_7rem_1fr_auto]">
                <span className="font-mono text-[12px]">{dayTimeLabel(ps[0].scheduledAt)}</span>
                <span className="flex items-center gap-1.5 text-muted-foreground">
                  {ps.map((x) => (
                    <PlatformGlyph key={x.id} platform={x.platform} className="size-3.5" />
                  ))}
                </span>
                <span lang={ps[0].language} className="truncate text-muted-foreground">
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
  );
}
