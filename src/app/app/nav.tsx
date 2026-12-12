"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BarChart3, Bot, ClipboardCheck, Handshake, Image as ImageIcon, LayoutGrid, MessageCircle, MoreHorizontal, Settings, Sun, Target, Smartphone } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

type Item = { href: string; label: string; icon: typeof Sun; short?: string };

export function Nav({ sandbox, hiring }: { sandbox: boolean; hiring: boolean }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const items: Item[] = [
    { href: "/app", label: "Today", icon: Sun },
    { href: "/app/hire", label: hiring ? "Hire Buna" : "The brief", icon: Handshake, short: hiring ? "Hire" : "Brief" },
    { href: "/app/goal", label: "Goal & plan", icon: Target, short: "Goal" },
    { href: "/app/studio", label: "Post studio", icon: ImageIcon, short: "Studio" },
    { href: "/app/results", label: "Results", icon: BarChart3 },
    { href: "/app/customers", label: "Customers", icon: MessageCircle },
    { href: "/app/agents", label: "Agents", icon: Bot },
    { href: "/app/quality", label: "Quality", icon: ClipboardCheck },
    { href: "/app/setup", label: "Setup", icon: Settings },
    ...(sandbox ? [{ href: "/app/sandbox", label: "Telegram sandbox", icon: Smartphone, short: "Sandbox" }] : []),
  ];
  const active = (href: string) => (href === "/app" ? path === "/app" : path.startsWith(href));
  const primary = items.filter((i) => ["/app", "/app/goal", "/app/studio", "/app/results"].includes(i.href));
  const more = items.filter((i) => !primary.includes(i));

  return (
    <>
      <nav className="hidden w-56 shrink-0 md:block" aria-label="Dashboard">
        <ul className="sticky top-20 space-y-0.5">
          {items.map((it) => (
            <li key={it.href}>
              <Link
                href={it.href}
                aria-current={active(it.href) ? "page" : undefined}
                className={cn(
                  "group flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition",
                  active(it.href) ? "bg-roast text-cream shadow-sm" : "text-espresso/80 hover:bg-secondary hover:text-espresso",
                  it.href === "/app/hire" && hiring && !active(it.href) && "text-cherry",
                )}
              >
                <it.icon className="size-4 shrink-0" aria-hidden />
                {it.label}
                {it.href === "/app/hire" && hiring && <span className="ml-auto size-2 rounded-full bg-cherry" aria-label="needs you" />}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Dashboard">
        <ul className="grid grid-cols-5">
          {primary.map((it) => (
            <li key={it.href}>
              <Link href={it.href} aria-current={active(it.href) ? "page" : undefined} className={cn("flex flex-col items-center gap-0.5 px-1 py-2 text-[11px]", active(it.href) ? "font-semibold text-roast" : "text-muted-foreground")}>
                <it.icon className="size-5" aria-hidden />
                {it.short ?? it.label}
              </Link>
            </li>
          ))}
          <li>
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger className={cn("flex w-full flex-col items-center gap-0.5 px-1 py-2 text-[11px]", more.some((m) => active(m.href)) ? "font-semibold text-roast" : "text-muted-foreground")} aria-label="More screens">
                {hiring ? <LayoutGrid className="size-5 text-cherry" aria-hidden /> : <MoreHorizontal className="size-5" aria-hidden />}
                More
              </PopoverTrigger>
              <PopoverContent side="top" align="end" className="w-56 p-1">
                <ul>
                  {more.map((it) => (
                    <li key={it.href}>
                      <Link href={it.href} onClick={() => setOpen(false)} aria-current={active(it.href) ? "page" : undefined} className={cn("flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm", active(it.href) ? "bg-secondary font-semibold" : "hover:bg-secondary")}>
                        <it.icon className="size-4" aria-hidden />
                        {it.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </PopoverContent>
            </Popover>
          </li>
        </ul>
      </nav>
    </>
  );
}
