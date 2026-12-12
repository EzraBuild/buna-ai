import type { ReactNode } from "react";
import { db } from "@/lib/db";
import { requireAccess, listMemberships } from "@/lib/access";
import { businessNow, shortDate, clockLabel, addisParts } from "@/lib/time";
import { Badge, LiveDot } from "@/components/base";
import { Logo } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";
import { aiMode } from "@/lib/ai/run";
import { isSandbox } from "@/lib/telegram/sandbox";
import { CommandPalette, type CommandEntity } from "./command";
import { MobileTabs, Sidebar } from "./nav";
import { UserMenu } from "./user-menu";

function ago(from: Date | null | undefined, now = Date.now()): string {
  if (!from) return "no ticks yet";
  const m = Math.round((now - from.getTime()) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

/** The scheduler counts as live when a background job finished in the last 15 minutes. */
function isFresh(at: Date | null | undefined): boolean {
  return at ? Date.now() - at.getTime() < 15 * 60_000 : false;
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { business, user, canEdit } = await requireAccess();
  const now = businessNow(business);
  const p = addisParts(now);
  const [hiringGoal, activeGoal, memberships, approvals, customers, lastJob] = await Promise.all([
    db.goal.findFirst({ where: { businessId: business.id, status: { in: ["HIRING", "PLANNING"] } } }),
    db.goal.findFirst({ where: { businessId: business.id, status: "ACTIVE" } }),
    listMemberships(user.id),
    db.approval.findMany({ where: { businessId: business.id, status: "PENDING" }, orderBy: { expiresAt: "asc" }, take: 8, select: { title: true, expiresAt: true } }),
    db.customer.findMany({ where: { businessId: business.id, firstName: { not: null } }, orderBy: { createdAt: "desc" }, take: 20, select: { firstName: true } }),
    db.job.findFirst({ where: { finishedAt: { not: null } }, orderBy: { finishedAt: "desc" }, select: { finishedAt: true } }),
  ]);
  const mode = aiMode();
  const sandbox = isSandbox();
  const hiring = Boolean(hiringGoal) || !activeGoal;
  const fresh = isFresh(lastJob?.finishedAt);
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
        <div className="flex h-12 items-center gap-2 border-b border-line px-3 max-lg:justify-center">
          <Logo href="/app" compact />
          <span className="truncate text-[13px] font-medium max-lg:hidden">{business.name}</span>
        </div>
        <Sidebar sandbox={sandbox} hiring={hiring} waiting={approvals.length} />
        {modes.length > 0 && (
          <div className="hidden space-y-1 border-t border-line px-3 py-3 lg:block">
            <div className="label-mono mb-1">Running in</div>
            {modes.map((m) => (
              <div key={m.text} className="flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground">
                <span className={m.tone === "warn" ? "text-warn" : m.tone === "bad" ? "text-bad" : m.tone === "info" ? "text-info" : "text-dim"}>■</span>
                {m.text}
              </div>
            ))}
          </div>
        )}
        <div className="border-t border-line p-1">
          <UserMenu name={user.name} email={user.email} businesses={memberships.map((m) => ({ id: m.businessId, name: m.business.name, current: m.businessId === business.id }))} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-12 items-center gap-3 border-b border-line bg-background/90 px-3 backdrop-blur sm:px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-2 md:hidden">
            <Logo href="/app" compact />
            <span className="truncate text-[13px] font-medium">{business.name}</span>
          </div>
          <div className="min-w-0 md:flex-1">
            <CommandPalette sandbox={sandbox} hiring={hiring} entities={entities} />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            {!canEdit && <Badge tone="warn">Read-only</Badge>}
            {business.clockOffsetMinutes !== 0 && (
              <Badge tone="info" mono className="max-xl:hidden">
                Demo · {shortDate(now)} {clockLabel(p.hour, p.minute)}
              </Badge>
            )}
            <span className="flex items-center gap-1.5 px-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground" title={lastJob?.finishedAt ? `Last background job finished ${lastJob.finishedAt.toISOString()}` : "The scheduler hasn't run yet"}>
              <LiveDot tone={fresh ? "good" : "warn"} />
              <span>{fresh ? "Live" : "Idle"}</span>
              <span className="text-dim normal-case tracking-normal max-sm:hidden">· tick {ago(lastJob?.finishedAt)}</span>
            </span>
            <ThemeToggle />
            <span className="md:hidden">
              <UserMenu compact name={user.name} email={user.email} businesses={memberships.map((m) => ({ id: m.businessId, name: m.business.name, current: m.businessId === business.id }))} />
            </span>
          </div>
        </header>
        <main id="main" className="min-w-0 flex-1 animate-fade px-3 pb-28 pt-5 sm:px-4 md:pb-10 lg:px-6 2xl:px-8">
          {children}
        </main>
      </div>
      <MobileTabs sandbox={sandbox} hiring={hiring} />
    </div>
  );
}
