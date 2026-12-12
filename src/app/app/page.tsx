import Link from "next/link";
import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { Badge, ButtonLink, Card, Empty, Notice, PageHeader, Stat, buttonClass } from "@/components/base";
import { Meter, StatusPill } from "@/components/charts";
import { RunButton } from "@/components/client";
import { decide, postDecision, dismissAlert } from "./actions";
import { computeForecast } from "@/lib/analytics/metrics";
import { addisStartOfDay, businessNow, dayTimeLabel, shortDate, MS_DAY } from "@/lib/time";
import { birr } from "@/lib/money";

export default async function Today() {
  const { business, canEdit } = await requireAccess();
  const now = businessNow(business);
  const dayStart = addisStartOfDay(now);
  const dayEnd = new Date(dayStart.getTime() + MS_DAY);
  const [alerts, menuCount, goal, approvals, reviewPosts, todayPosts, claimed, redeemed, handoffs, bookings] = await Promise.all([
    db.alert.findMany({ where: { businessId: business.id, resolvedAt: null }, orderBy: { createdAt: "desc" }, take: 6 }),
    db.menuItem.count({ where: { businessId: business.id } }),
    db.goal.findFirst({ where: { businessId: business.id, status: { in: ["HIRING", "PLANNING", "ACTIVE", "REVIEW"] } }, orderBy: { createdAt: "desc" } }),
    db.approval.findMany({ where: { businessId: business.id, status: "PENDING" }, orderBy: { createdAt: "asc" } }),
    db.post.findMany({ where: { businessId: business.id, status: "PENDING_APPROVAL" }, orderBy: { scheduledAt: "asc" } }),
    db.post.findMany({ where: { businessId: business.id, scheduledAt: { gte: dayStart, lt: dayEnd }, status: { notIn: ["SKIPPED"] } }, orderBy: { scheduledAt: "asc" } }),
    db.code.count({ where: { businessId: business.id, issuedAt: { gte: dayStart, lt: dayEnd } } }),
    db.redemption.count({ where: { businessId: business.id, createdAt: { gte: dayStart, lt: dayEnd } } }),
    db.conversation.count({ where: { businessId: business.id, status: "HANDED_OFF" } }),
    db.booking.count({ where: { businessId: business.id, status: "REQUESTED" } }),
  ]);
  const f = goal?.status === "ACTIVE" ? await computeForecast(business, goal) : null;
  const groups = new Map<string, (typeof reviewPosts)[number][]>();
  for (const p of reviewPosts) groups.set(p.groupId, [...(groups.get(p.groupId) ?? []), p]);
  const todayGroups = new Map<string, (typeof todayPosts)[number][]>();
  for (const p of todayPosts) todayGroups.set(p.groupId, [...(todayGroups.get(p.groupId) ?? []), p]);

  return (
    <div className="space-y-5">
      <PageHeader title="Today" subtitle={`${business.name} · ${shortDate(now)}`} />
      {business.paused && <Notice tone="warn">Buna is paused: nothing is published or sent to customers. Send /resume in Telegram to continue.</Notice>}
      {alerts.map((a) => (
        <div key={a.id} className="flex items-start justify-between gap-3">
          <div className="flex-1">
            <Notice tone={a.severity === "critical" ? "bad" : a.severity === "warning" ? "warn" : "info"}>{a.message}</Notice>
          </div>
          {canEdit && <RunButton run={dismissAlert.bind(null, a.id)} label="Dismiss" />}
        </div>
      ))}

      <Card title="Your goal" action={goal && <Link href="/app/goal" className="text-xs text-roast underline">Goal & plan</Link>}>
        {menuCount === 0 ? (
          <Empty title="Finish setup first" action={<ButtonLink href="/app/setup">Go to Setup</ButtonLink>}>
            Import your menu and link your Telegram, then tell Buna what you want.
          </Empty>
        ) : !goal ? (
          <Empty title="No goal yet" action={canEdit ? <ButtonLink href="/app/hire" variant="accent">Hire Buna</ButtonLink> : undefined}>
            Brief Buna here or in Telegram, in your own words. For example: &ldquo;My afternoons are empty. I want more people in between 2 and 5.&rdquo;
          </Empty>
        ) : (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">&ldquo;{goal.jobText}&rdquo;</p>
            <p className="font-medium">{goal.measureText ?? "Agreeing the measure in Telegram…"}</p>
            {f && goal.target ? (
              <>
                <div className="flex flex-wrap items-baseline gap-3">
                  <span className="text-4xl font-semibold tabular-nums">{f.progress}</span>
                  <span className="text-muted-foreground">of {goal.target} redeemed</span>
                  <StatusPill status={f.status} />
                  <span className="text-sm text-muted-foreground">{Math.round(f.probability * 100)}% likely · heading for about {f.expectedAtDeadline}</span>
                </div>
                <Meter value={f.progress} max={goal.target} label={goal.deadline ? `Deadline ${shortDate(goal.deadline)}${goal.baselineIsEstimate ? " · baseline is an estimate" : ""}` : undefined} />
              </>
            ) : (
              <Badge tone="info">{goal.status === "HIRING" ? "Hiring chat in progress" : goal.status === "PLANNING" ? "Plan waiting for your OK" : goal.status === "REVIEW" ? "Goal review ready" : goal.status}</Badge>
            )}
          </div>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Posts today" value={todayGroups.size} hint={`${todayPosts.filter((p) => p.status === "PUBLISHED").length} out across platforms`} />
        <Stat label="Codes claimed today" value={claimed} />
        <Stat label="Redeemed today" value={redeemed} />
        <Stat label="Customers waiting" value={handoffs + bookings} hint={`${handoffs} messages, ${bookings} bookings`} tone={handoffs + bookings ? "warn" : undefined} />
      </div>

      <Card title={`Waiting for your OK · ${approvals.length}`}>
        {approvals.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing important is waiting. Buna asks only about decisions that matter, like a new discount.</p>
        ) : (
          <ul className="space-y-3">
            {approvals.map((a) => (
              <li key={a.id} className="rounded-xl border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{a.title}</span>
                  <Badge tone={a.tier === "IMPORTANT" ? "warn" : "neutral"}>{a.tier.toLowerCase()}</Badge>
                  {a.costCents ? <span className="text-xs text-muted-foreground">up to {birr(a.costCents)}</span> : null}
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-espresso">{a.summary.trim()}</p>
                {a.why && <p className="mt-1 text-xs text-muted-foreground">Why: {a.why}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <RunButton run={decide.bind(null, a.id, "approve")} label="Approve" className={buttonClass.primary} disabled={!canEdit} />
                  <RunButton run={decide.bind(null, a.id, "reject")} label="No" className={buttonClass.secondary} disabled={!canEdit} />
                  <span className="text-xs text-muted-foreground">If you don&apos;t answer by {dayTimeLabel(a.expiresAt)}, Buna won&apos;t run it.</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={`Posts to review · ${groups.size}`} action={<Link href="/app/studio" className="text-xs text-roast underline">Post studio</Link>}>
        {groups.size === 0 ? (
          <p className="text-sm text-muted-foreground">No posts waiting.{business.autonomyLevel === 3 ? " At level 3 posts go out on their own and appear in the brief." : ""}</p>
        ) : (
          <ul className="space-y-2">
            {[...groups.entries()].slice(0, 5).map(([gid, ps]) => (
              <li key={gid} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-secondary/60 p-2 text-sm">
                <span>
                  <span className="font-medium">{dayTimeLabel(ps[0].scheduledAt)}</span> · {ps.map((p) => p.platform.toLowerCase()).join(", ")} · <span className="text-muted-foreground">{ps[0].caption.slice(0, 70)}…</span>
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
