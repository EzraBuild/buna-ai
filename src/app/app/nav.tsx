"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BarChart3, Bot, ClipboardCheck, Handshake, Image as ImageIcon, LayoutGrid, MessageCircle, MoreHorizontal, Settings, Smartphone, Sun, Target } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type NavItem = { href: string; label: string; icon: typeof Sun; short?: string; group: "work" | "setup" };

export function navItems(sandbox: boolean, hiring: boolean): NavItem[] {
  return [
    { href: "/app", label: "Today", icon: Sun, group: "work" },
    { href: "/app/hire", label: hiring ? "Hire Buna" : "The brief", icon: Handshake, short: hiring ? "Hire" : "Brief", group: "work" },
    { href: "/app/goal", label: "Goal & plan", icon: Target, short: "Goal", group: "work" },
    { href: "/app/studio", label: "Post studio", icon: ImageIcon, short: "Studio", group: "work" },
    { href: "/app/results", label: "Results", icon: BarChart3, group: "work" },
    { href: "/app/customers", label: "Customers", icon: MessageCircle, group: "work" },
    { href: "/app/agents", label: "Agents", icon: Bot, group: "work" },
    { href: "/app/quality", label: "Quality", icon: ClipboardCheck, group: "setup" },
    { href: "/app/setup", label: "Setup", icon: Settings, group: "setup" },
    ...(sandbox ? [{ href: "/app/sandbox", label: "Telegram sandbox", icon: Smartphone, short: "Sandbox", group: "setup" as const }] : []),
  ];
}

const isActive = (path: string, href: string) => (href === "/app" ? path === "/app" : path.startsWith(href));

/** Slim left sidebar: icons only at md, icons and labels from lg. */
export function Sidebar({ sandbox, hiring, waiting }: { sandbox: boolean; hiring: boolean; waiting: number }) {
  const path = usePathname();
  const items = navItems(sandbox, hiring);
  const groups: [string, NavItem[]][] = [
    ["Work", items.filter((i) => i.group === "work")],
    ["Setup", items.filter((i) => i.group === "setup")],
  ];
  return (
    <nav aria-label="Dashboard" className="flex-1 overflow-y-auto px-2 py-3">
      {groups.map(([name, list]) => (
        <div key={name} className="mb-4">
          <div className="label-mono mb-1 hidden px-2 lg:block">{name}</div>
          <ul className="space-y-0.5">
            {list.map((it) => {
              const active = isActive(path, it.href);
              const dot = (it.href === "/app/hire" && hiring) || (it.href === "/app" && waiting > 0);
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    aria-current={active ? "page" : undefined}
                    title={it.label}
                    className={cn(
                      "relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[14px] transition-colors max-lg:justify-center",
                      active ? "bg-card font-medium text-foreground ring-1 ring-line" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                    )}
                  >
                    {active && <span className="absolute inset-y-0 left-0 w-0.5 bg-crema" aria-hidden />}
                    <it.icon className="size-4 shrink-0" aria-hidden />
                    <span className="truncate max-lg:sr-only">{it.label}</span>
                    {it.href === "/app" && waiting > 0 && <span className="ml-auto bg-crema px-1.5 font-mono text-[11px] font-semibold leading-5 text-crema-foreground max-lg:hidden">{waiting}</span>}
                    {dot && <span className="absolute right-1 top-1 size-1.5 rounded-full bg-crema lg:hidden" aria-label="needs you" />}
                    {it.href === "/app/hire" && hiring && <span className="ml-auto size-1.5 rounded-full bg-crema max-lg:hidden" aria-label="needs you" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/** Phone tab bar: four main screens and "More". */
export function MobileTabs({ sandbox, hiring }: { sandbox: boolean; hiring: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const items = navItems(sandbox, hiring);
  const primary = items.filter((i) => ["/app", "/app/goal", "/app/studio", "/app/results"].includes(i.href));
  const more = items.filter((i) => !primary.includes(i));
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Dashboard">
      <ul className="grid grid-cols-5">
        {primary.map((it) => {
          const active = isActive(path, it.href);
          return (
            <li key={it.href}>
              <Link href={it.href} aria-current={active ? "page" : undefined} className={cn("relative flex flex-col items-center gap-1 px-1 pb-2 pt-2.5 font-mono text-[10px] uppercase tracking-wider", active ? "text-foreground" : "text-dim")}>
                {active && <span className="absolute inset-x-4 top-0 h-0.5 bg-crema" aria-hidden />}
                <it.icon className="size-[18px]" aria-hidden />
                {it.short ?? it.label}
              </Link>
            </li>
          );
        })}
        <li>
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger className={cn("relative flex w-full flex-col items-center gap-1 px-1 pb-2 pt-2.5 font-mono text-[10px] uppercase tracking-wider", more.some((m) => isActive(path, m.href)) ? "text-foreground" : "text-dim")} aria-label="More screens">
              {hiring ? <LayoutGrid className="size-[18px] text-crema" aria-hidden /> : <MoreHorizontal className="size-[18px]" aria-hidden />}
              More
            </PopoverTrigger>
            <PopoverContent side="top" align="end" className="w-60 rounded-none border-line-strong p-1">
              <ul>
                {more.map((it) => (
                  <li key={it.href}>
                    <Link href={it.href} onClick={() => setOpen(false)} aria-current={isActive(path, it.href) ? "page" : undefined} className={cn("flex h-10 items-center gap-2.5 px-3 text-sm", isActive(path, it.href) ? "bg-accent" : "hover:bg-accent")}>
                      <it.icon className="size-4" aria-hidden />
                      {it.label}
                      {it.href === "/app/hire" && hiring && <span className="ml-auto size-1.5 rounded-full bg-crema" aria-label="needs you" />}
                    </Link>
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
        </li>
      </ul>
    </nav>
  );
}
