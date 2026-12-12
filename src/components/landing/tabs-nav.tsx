"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { SECTIONS } from "./sections";


/** Numbered tabs over the scrolling pane; the tab of the section in view is marked. */
export function TabsNav() {
  const [active, setActive] = useState<string>(SECTIONS[0].id);
  useEffect(() => {
    const els = SECTIONS.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-20% 0px -65% 0px" },
    );
    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);
  return (
    <nav aria-label="Sections" className="sticky top-0 z-30 flex border-b border-line bg-background/95 backdrop-blur">
      <ol className="flex min-w-0 flex-1 overflow-x-auto no-scrollbar">
        {SECTIONS.map((s, i) => (
          <li key={s.id} className="flex-1">
            <a
              href={`#${s.id}`}
              aria-current={active === s.id ? "true" : undefined}
              className={cn(
                "relative flex h-11 items-center justify-center gap-1.5 whitespace-nowrap border-r border-line px-4 font-mono text-[11px] uppercase tracking-wider transition-colors",
                active === s.id ? "text-foreground" : "text-dim hover:text-muted-foreground",
              )}
            >
              <span className={active === s.id ? "text-muted-foreground" : ""}>{String(i + 1).padStart(2, "0")}</span>
              {s.label}
              {active === s.id && <span className="absolute inset-x-0 bottom-0 h-px bg-foreground" aria-hidden />}
            </a>
          </li>
        ))}
      </ol>
      <Link href="/auth/sign-in" className="hidden h-11 shrink-0 items-center gap-1.5 bg-foreground px-6 font-mono text-[11px] uppercase tracking-wider text-background transition-colors hover:bg-foreground/85 sm:flex">
        Sign in <ArrowUpRight className="size-3.5" aria-hidden />
      </Link>
    </nav>
  );
}
