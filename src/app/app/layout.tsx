import type { ReactNode } from "react";
import { requireAccess, listMemberships } from "@/lib/access";
import { businessNow, shortDate, clockLabel, addisParts } from "@/lib/time";
import { Badge } from "@/components/base";
import { Logo } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";
import { Drawer } from "@/components/drawer";
import { Activity as ActivityIcon } from "lucide-react";
import { ActivityFeed } from "./activity";
import Link from "next/link";
import { aiMode } from "@/lib/ai/run";
import { computeForecast } from "@/lib/analytics/metrics";
import { isSandbox } from "@/lib/telegram/sandbox";
import { CommandPalette, type CommandEntity } from "./command";
import { MobileTabs, Sidebar } from "./nav";
import { UserMenu } from "./user-menu";
import { db } from "@/lib/db";

function ago(from: Date | null | undefined, now = Date.now()): string {
  if (!from) return "no ticks yet";
  const m = Math.round((now - from.getTime()) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

/** The scheduler ticks every 5 minutes; it counts as live when it ran in the last 15 (the same line as /api/health). */
function isFresh(at: Date | null | undefined): boolean {
  return at ? Date.now() - at.getTime() < 15 * 60_000 : false;
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { business, user, canEdit, tdb } = await requireAccess();
  const now = businessNow(business);
  const p = addisParts(now);
  const [hiringGoal, activeGoal, memberships, approvals, waiting, customers, tick, lastJob] = await Promise.all([
    tdb.goal.findFirst({ where: { businessId: business.id, status: { in: ["HIRING", "PLANNING"] } } }),
    tdb.goal.findFirst({ where: { businessId: business.id, status: "ACTIVE" } }),
    listMemberships(user.id),
    tdb.approval.findMany({ where: { businessId: business.id, status: "PENDING" }, orderBy: { expiresAt: "asc" }, take: 8, select: { title: true, expiresAt: true } }),
    tdb.approval.count({ where: { businessId: business.id, status: "PENDING" } }),
    tdb.customer.findMany({ where: { businessId: business.id, firstName: { not: null } }, orderBy: { createdAt: "desc" }, take: 20, select: { firstName: true } }),
    // The scheduler's own heartbeat says whether Buna is running; a quiet hour with no jobs isn't a problem.
    db.heartbeat.findUnique({ where: { name: "tick" }, select: { at: true } }),
    // Jobs are shared across cafés, so this one is scoped by hand.
    db.job.findFirst({ where: { businessId: business.id, finishedAt: { not: null } }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
  ]);
  // The goal at a glance in the sidebar: fresh numbers, so it always matches Today.
  const forecast = activeGoal ? await computeForecast(business, activeGoal) : null;
  const briefDay = p.hour < 19 ? "today" : "tomorrow";
  const mode = aiMode();
  const sandbox = isSandbox();
  const hiring = Boolean(hiringGoal) || !activeGoal;
  const fresh = isFresh(tick?.at);
  const entities: CommandEntity[] = [
    ...approvals.map((a) => ({ label: a.title, hint: `waiting · until ${shortDate(a.expiresAt)}`, href: "/app#approvals", group: "Waiting for your OK" })),
    ...customers.map((c) => ({ label: c.firstName ?? "Customer", hint: "customer", href: "/app/customers", group: "Customers" })),
  ];
  const modes = [
    business.clockOffsetMinutes !== 0 && { tone: "info" as const, text: `Demo clock · ${shortDate(now)} ${clockLabel(p.hour, p.minute)}` },
    mode === "offline" && { tone: "warn" as const, text: "Offline AI" },
    mode === "missing" && { tone: "bad" as const, text: "No Gemini key" },
    sandbox && { tone: "neutral" as const, text: "Telegram sandbox" },
    process.env.PLATFORM_SANDBOX === "1" && { tone: "neutral" as const, text: "Platform sandbox" },
  ].filter(Boolean) as { tone: "info" | "warn" | "bad" | "neutral"; text: string }[];

  return (
    <div className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="sticky top-0 hidden h-screen w-14 shrink-0 flex-col border-r border-line md:flex lg:w-56">
        <div className="flex h-14 items-center gap-2 px-3 max-lg:justify-center">
          <Logo href="/app" compact />
          <span className="truncate text-[13px] font-medium max-lg:hidden">{business.name}</span>
        </div>
        <Sidebar sandbox={sandbox} hiring={hiring} waiting={waiting} />
        {activeGoal?.target && forecast && (
          <Link
            href="/app/goal"
            className="mx-3 mb-3 block border border-line bg-card p-3 text-[12px] transition-colors hover:border-foreground/40 max-lg:hidden [@media(max-height:760px)]:hidden"
            aria-label={`Goal: ${forecast.progress} of ${activeGoal.target} customers. Open Goal and plan.`}
          >
            <span className="flex items-center justify-between text-muted-foreground">
              <span>Goal</span>
              <span>{activeGoal.deadline ? `by ${shortDate(activeGoal.deadline)}` : ""}</span>
            </span>
            <span className="mt-1 block text-[16px] font-semibold tabular-nums">
              {forecast.progress} <span className="text-[12px] font-normal text-muted-foreground">of {activeGoal.target}</span>
            </span>
            <span className="mt-2 block h-1 bg-muted" aria-hidden>
              <span className="block h-1 bg-crema" style={{ width: `${Math.min(100, Math.round((forecast.progress / activeGoal.target) * 100))}%` }} />
            </span>
            <span className="mt-2 block text-muted-foreground">Next brief {briefDay} at 7 pm</span>
          </Link>
        )}
        {modes.length > 0 && (
          <div className="hidden flex-wrap gap-1.5 border-t border-line px-3 py-3 lg:flex">
            {modes.map((m) => (
              <Badge key={m.text} tone={m.tone === "neutral" ? "neutral" : m.tone}>
                {m.text}
              </Badge>
            ))}
          </div>
        )}
        <div className="border-t border-line p-1">
          <UserMenu name={user.name} email={user.email} businesses={memberships.map((m) => ({ id: m.businessId, name: m.business.name, current: m.businessId === business.id, owner: m.role === "OWNER" }))} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-background/85 px-3 backdrop-blur sm:px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-2 md:hidden">
            <Logo href="/app" compact />
            <span className="truncate text-[13px] font-medium">{business.name}</span>
          </div>
          <div className="min-w-0 md:flex-1">
            <CommandPalette sandbox={sandbox} hiring={hiring} entities={entities} />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            {!canEdit && (
              <>
                <Badge tone="warn">Read-only</Badge>
                <Link href="/welcome?new=1" className="px-1 text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline max-lg:hidden">
                  Hire Buna for your café
                </Link>
              </>
            )}
            {business.clockOffsetMinutes !== 0 && (
              <Badge tone="info" className="max-xl:hidden">
                Demo clock · {shortDate(now)} {clockLabel(p.hour, p.minute)}
              </Badge>
            )}
            <span
              className={`px-1 text-[13px] max-sm:hidden ${fresh ? "text-muted-foreground" : "text-warn"}`}
              title={`${tick ? `The scheduler ran at ${tick.at.toISOString()}; it runs every 5 minutes.` : "The scheduler hasn't run yet."} ${lastJob?.finishedAt ? `Last job for this café finished ${ago(lastJob.finishedAt)}.` : "No jobs for this café yet."}`}
            >
              {tick ? `Buna checked in ${ago(tick.at)}` : "Waiting for the scheduler"}
            </span>
            <Drawer
              title="What Buna did"
              description="Every step each agent took, newest first."
              trigger={
                <>
                  <ActivityIcon className="size-4" aria-hidden /> <span className="max-sm:sr-only">Activity</span>
                </>
              }
              triggerClassName="inline-flex h-8 items-center gap-1.5 border border-line px-2.5 text-[13px] text-muted-foreground transition-colors hover:border-line-strong hover:text-foreground"
            >
              <ActivityFeed businessId={business.id} limit={40} />
            </Drawer>
            <ThemeToggle />
            <span className="md:hidden">
              <UserMenu compact name={user.name} email={user.email} businesses={memberships.map((m) => ({ id: m.businessId, name: m.business.name, current: m.businessId === business.id, owner: m.role === "OWNER" }))} />
            </span>
          </div>
        </header>
        <main id="main" className="min-w-0 flex-1 animate-fade px-3 pb-28 pt-6 sm:px-5 md:pb-12 lg:px-8">
          {children}
        </main>
      </div>
      <MobileTabs sandbox={sandbox} hiring={hiring} />
    </div>
  );
}
