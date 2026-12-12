import type { ReactNode } from "react";
import { db } from "@/lib/db";
import { requireAccess, listMemberships } from "@/lib/access";
import { businessNow, shortDate, clockLabel, addisParts } from "@/lib/time";
import { Badge } from "@/components/base";
import { Logo } from "@/components/brand";
import { aiMode } from "@/lib/ai/run";
import { isSandbox } from "@/lib/telegram/sandbox";
import { Nav } from "./nav";
import { UserMenu } from "./user-menu";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { business, user, canEdit } = await requireAccess();
  const now = businessNow(business);
  const p = addisParts(now);
  const [hiringGoal, activeGoal, memberships] = await Promise.all([
    db.goal.findFirst({ where: { businessId: business.id, status: { in: ["HIRING", "PLANNING"] } } }),
    db.goal.findFirst({ where: { businessId: business.id, status: "ACTIVE" } }),
    listMemberships(user.id),
  ]);
  const mode = aiMode();
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-card focus:px-3 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-20 border-b border-border/70 bg-background/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <Logo href="/app" compact />
            <span className="truncate font-heading text-lg text-espresso">{business.name}</span>
            {!canEdit && <Badge tone="warn">Read-only</Badge>}
          </div>
          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-1.5 lg:flex">
              {business.clockOffsetMinutes !== 0 && <Badge tone="info">Demo clock · {shortDate(now)} {clockLabel(p.hour, p.minute)}</Badge>}
              {mode === "offline" && <Badge tone="warn">Offline AI (scripted)</Badge>}
              {mode === "missing" && <Badge tone="bad">No Gemini key</Badge>}
              {isSandbox() && <Badge tone="warn">Telegram sandbox</Badge>}
              {process.env.PLATFORM_SANDBOX === "1" && <Badge tone="warn">Platform sandbox</Badge>}
            </div>
            <UserMenu name={user.name} email={user.email} businesses={memberships.map((m) => ({ id: m.businessId, name: m.business.name, current: m.businessId === business.id }))} />
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-6xl gap-8 px-4 pb-28 pt-6 md:pb-12">
        <Nav sandbox={isSandbox()} hiring={Boolean(hiringGoal) || !activeGoal} />
        <main id="main" className="min-w-0 flex-1 animate-fade">
          {children}
        </main>
      </div>
    </div>
  );
}
