import { tenantDb } from "@/lib/tenant";
import { Badge } from "@/components/base";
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
    return <p className="px-5 py-6 text-[13px] text-muted-foreground">Nothing yet. Each agent reports here as it works.</p>;
  }
  const days = entries.map((e) => shortDate(e.at));
  return (
    <ol className="py-1">
      {entries.map((e, i) => {
        const day = days[i];
        const showDay = i > 0 && day !== days[i - 1];
        return (
          <li key={i} className="text-[13px]">
            {showDay && <div className="px-5 pb-1 pt-3 text-xs font-medium text-muted-foreground">{day}</div>}
            <div className="flex items-baseline gap-3 px-5 py-2.5">
              <span className="w-12 shrink-0 text-xs tabular-nums text-muted-foreground" title={e.at.toISOString()}>
                {time(e.at)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-medium capitalize text-foreground">{e.who}</span> <span className="text-muted-foreground">{e.text}</span>
                {e.tone !== "neutral" && (
                  <Badge tone={e.tone === "good" ? "good" : e.tone === "warn" ? "warn" : e.tone === "bad" ? "bad" : "info"} className="ml-2 h-5 align-middle">
                    {e.status}
                  </Badge>
                )}
              </span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function FeedHeader({ label = "What Buna did" }: { label?: string }) {
  return (
    <div className="border-b border-line px-5 py-4">
      <h2 className="text-[15px] font-semibold tracking-tight">{label}</h2>
    </div>
  );
}
