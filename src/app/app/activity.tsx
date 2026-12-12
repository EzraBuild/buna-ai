import { tenantDb } from "@/lib/tenant";
import { Badge, LiveDot } from "@/components/base";
import { addisParts, clockLabel, shortDate } from "@/lib/time";

const RUN_TEXT: Record<string, string> = {
  hiring_job: "read the job you gave it",
  hiring_why: "asked why it matters",
  hiring_measure: "proposed how to measure it",
  hiring_baseline: "checked where you are today",
  first_plan: "wrote the first plan",
  replan: "rewrote the plan",
  write_plan: "wrote a plan",
  draft_post: "drafted a post",
  filming_brief: "wrote a TikTok filming brief",
  reply: "answered a customer",
  owner_message: "read your message",
  menu_import: "read your menu",
  voice_note: "learned your voice",
  shorten: "shortened a caption",
  broadcast: "wrote a broadcast",
  competitors: "summed up competitors",
  goal_review: "wrote the goal review",
};
const CAP_TEXT: Record<string, string> = {
  create_offer: "a new offer",
  draft_post: "a post draft",
  filming_brief: "a filming brief",
  scan_calendar: "the calendar scan",
  check_weather: "the weather check",
  watch_competitors: "the competitor watch",
  weekly_report: "the weekly report",
  broadcast_offer: "a broadcast to customers",
  enable_winback: "win-back",
  create_event: "an event",
  publish_post: "a scheduled post",
  send_brief: "the daily brief",
  activate_plan: "a plan change",
  activate_first_plan: "the first plan",
  reschedule_post: "a post's timing",
  change_goal: "a goal change",
  send_winback_message: "a come-back offer",
};
const DECISION: Record<string, { verb: string; tone: "good" | "warn" | "bad" | "info" | "neutral" }> = {
  EXECUTED: { verb: "ran", tone: "good" },
  QUEUED_FOR_APPROVAL: { verb: "asked your OK for", tone: "warn" },
  REFUSED: { verb: "was blocked from", tone: "bad" },
  FAILED: { verb: "failed", tone: "bad" },
};

const human = (s: string) => s.replace(/_/g, " ");
const time = (d: Date) => {
  const p = addisParts(d);
  return clockLabel(p.hour, p.minute);
};

type Entry = { at: Date; who: string; text: string; tone: "good" | "warn" | "bad" | "info" | "neutral"; status: string };

/** What each agent just did: policy-gate decisions and agent runs, newest first. */
export async function ActivityFeed({ businessId, limit = 14 }: { businessId: string; limit?: number }) {
  const tdb = tenantDb(businessId);
  const [logs, runs] = await Promise.all([
    tdb.actionLog.findMany({ where: { businessId }, orderBy: { createdAt: "desc" }, take: limit, select: { capability: true, decision: true, actor: true, reason: true, createdAt: true } }),
    tdb.agentRun.findMany({ where: { businessId }, orderBy: { createdAt: "desc" }, take: limit, select: { agent: true, purpose: true, status: true, error: true, createdAt: true } }),
  ]);
  const entries: Entry[] = [
    ...logs.map((l) => {
      const d = DECISION[l.decision] ?? { verb: human(l.decision.toLowerCase()), tone: "neutral" as const };
      return { at: l.createdAt, who: l.actor === "runtime" ? "gate" : l.actor, text: `${d.verb} ${CAP_TEXT[l.capability] ?? human(l.capability)}${l.reason && l.decision !== "EXECUTED" ? ` · ${l.reason}` : ""}`, tone: d.tone, status: l.decision === "QUEUED_FOR_APPROVAL" ? "waiting" : l.decision.toLowerCase() };
    }),
    ...runs.map((r) => ({ at: r.createdAt, who: r.agent, text: r.status === "ERROR" ? `couldn't finish: ${RUN_TEXT[r.purpose] ?? human(r.purpose)}` : RUN_TEXT[r.purpose] ?? human(r.purpose), tone: (r.status === "ERROR" ? "bad" : r.status === "RUNNING" ? "info" : "neutral") as Entry["tone"], status: r.status.toLowerCase() })),
  ]
    .sort((a, b) => b.at.getTime() - a.at.getTime())
    .slice(0, limit);

  if (entries.length === 0) {
    return <p className="px-4 py-6 font-mono text-[12px] text-dim">&gt; Waiting for the first task. Agents report here as they work.</p>;
  }
  const days = entries.map((e) => shortDate(e.at));
  return (
    <ol className="divide-y divide-line">
      {entries.map((e, i) => {
        const day = days[i];
        const showDay = i > 0 && day !== days[i - 1];
        return (
          <li key={i} className="text-[13px]">
            {showDay && <div className="label-mono border-b border-line bg-raised/40 px-4 py-1">{day}</div>}
            <div className="grid grid-cols-[3.25rem_5.5rem_1fr] items-baseline gap-2 px-4 py-2 max-sm:grid-cols-[3.25rem_1fr]">
            <span className="font-mono text-[11px] text-dim" title={e.at.toISOString()}>
              {time(e.at)}
            </span>
            <span className="max-sm:hidden">
              <Badge tone={e.who === "owner" ? "brand" : "neutral"} mono>
                {e.who}
              </Badge>
            </span>
            <span className="min-w-0 text-muted-foreground">
              <span className="text-foreground sm:hidden">{e.who} </span>
              {e.text}
              {e.tone !== "neutral" && <span className={`ml-2 font-mono text-[10px] uppercase tracking-wider ${e.tone === "good" ? "text-good" : e.tone === "warn" ? "text-warn" : e.tone === "bad" ? "text-bad" : "text-info"}`}>{e.status}</span>}
            </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function FeedHeader({ label = "Live activity" }: { label?: string }) {
  return (
    <div className="flex h-10 items-center justify-between border-b border-line px-4">
      <span className="label-mono">{label}</span>
      <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-good">
        <LiveDot /> listening
      </span>
    </div>
  );
}
