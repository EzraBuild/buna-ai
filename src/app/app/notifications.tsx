import { Bell } from "lucide-react";
import { Drawer } from "@/components/drawer";
import { RunButton } from "@/components/client";
import { buttonClass } from "@/components/base";
import { cn } from "@/lib/utils";
import { ago } from "@/lib/time";
import { dismissAlerts } from "./actions";

export type Notification = { id: string; severity: string; message: string; createdAt: Date };

const edge = (severity: string) => (severity === "critical" ? "border-l-bad" : severity === "warning" ? "border-l-warn" : "border-l-info");

/** The bell in the header: what Buna wanted the owner to know, kept until it's dismissed. */
export function Notifications({ items, canEdit }: { items: Notification[]; canEdit: boolean }) {
  const n = items.length;
  return (
    <Drawer
      title="Notifications"
      description={n ? "Newest first. They stay here until you dismiss them." : undefined}
      width="max-w-lg"
      trigger={
        <>
          <Bell className="size-4" aria-hidden />
          {n > 0 && (
            <span className="absolute -right-1.5 -top-1.5 min-w-4 bg-crema px-1 text-center font-mono text-[10px] font-semibold leading-4 text-crema-foreground" aria-hidden>
              {n > 9 ? "9+" : n}
            </span>
          )}
          <span className="sr-only">{n ? `Notifications, ${n} waiting` : "Notifications"}</span>
        </>
      }
      triggerClassName="relative grid size-8 shrink-0 place-items-center border border-line text-muted-foreground transition-colors hover:border-line-strong hover:text-foreground"
    >
      {n === 0 ? (
        <p className="px-6 py-6 text-[14px] text-muted-foreground">You&apos;re all caught up.</p>
      ) : (
        <>
          {canEdit && n > 1 && (
            <div className="flex justify-end border-b border-line px-6 py-3">
              <RunButton run={dismissAlerts.bind(null, items.map((a) => a.id))} label="Dismiss all" className={buttonClass.small} />
            </div>
          )}
          <ul className="divide-y divide-line">
            {items.map((a) => (
              <li key={a.id} className={cn("border-l-[3px] px-6 py-4", edge(a.severity))}>
                <p className="whitespace-pre-line break-words text-[13px] leading-relaxed">{a.message}</p>
                <div className="mt-2 flex items-center justify-between gap-3">
                  <span className="text-[12px] text-muted-foreground">{ago(a.createdAt)}</span>
                  {canEdit && <RunButton run={dismissAlerts.bind(null, [a.id])} label="Dismiss" className={buttonClass.small} />}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </Drawer>
  );
}
