"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Dialog as D } from "radix-ui";
import { ArrowRight, CornerDownLeft, LogOut, Moon, Search, Sun } from "lucide-react";
import { Kbd } from "@/components/base";
import { setTheme, useTheme } from "@/components/theme";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { navItems } from "./nav";

export type CommandEntity = { label: string; hint?: string; href: string; group: string };

const noop = () => () => {};
function useShortcutLabel() {
  return useSyncExternalStore(noop, () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K"), () => "Ctrl K");
}

type Cmd = { id: string; label: string; hint?: string; group: string; icon?: React.ReactNode; run: () => void };

/** ⌘K / Ctrl+K: jump to any screen, an approval waiting, a recent post, or switch theme. */
export function CommandPalette({ sandbox, hiring, entities }: { sandbox: boolean; hiring: boolean; entities: CommandEntity[] }) {
  const router = useRouter();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const shortcut = useShortcutLabel();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => () => {
    setOpen(false);
    router.push(href);
  };
  const all: Cmd[] = useMemo(
    () => [
      ...navItems(sandbox, hiring).map((n) => ({ id: n.href, label: n.label, group: "Screens", icon: <n.icon className="size-4" aria-hidden />, run: go(n.href) })),
      ...entities.map((e, i) => ({ id: `e${i}`, label: e.label, hint: e.hint, group: e.group, icon: <ArrowRight className="size-4" aria-hidden />, run: go(e.href) })),
      { id: "theme", label: theme === "dark" ? "Switch to light theme" : "Switch to dark theme", group: "Actions", icon: theme === "dark" ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />, run: () => { setTheme(theme === "dark" ? "light" : "dark"); setOpen(false); } },
      { id: "signout", label: "Sign out", group: "Actions", icon: <LogOut className="size-4" aria-hidden />, run: async () => { setOpen(false); await authClient.signOut(); router.push("/"); } },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sandbox, hiring, entities, theme],
  );
  const results = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? all.filter((c) => `${c.label} ${c.hint ?? ""} ${c.group}`.toLowerCase().includes(t)) : all;
  }, [q, all]);
  const sel = Math.min(idx, Math.max(0, results.length - 1));

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const groups = [...new Set(results.map((r) => r.group))];
  return (
    <D.Root open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setQ(""); setIdx(0); } }}>
      <D.Trigger className="group flex h-8 items-center gap-2 border border-line text-[13px] text-dim transition-colors hover:border-line-strong hover:text-muted-foreground max-md:w-8 max-md:justify-center md:w-full md:max-w-72 md:px-2.5" aria-label="Search (Ctrl K)">
        <Search className="size-3.5" aria-hidden />
        <span className="flex-1 truncate text-left max-md:sr-only">Search screens, approvals, customers</span>
        <Kbd className="max-md:hidden">{shortcut}</Kbd>
      </D.Trigger>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-background/70 backdrop-blur-[2px] data-[state=open]:animate-fade" />
        <D.Content className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 border border-line-strong bg-popover shadow-2xl data-[state=open]:animate-rise" aria-describedby={undefined}>
          <D.Title className="sr-only">Command menu</D.Title>
          <div className="flex items-center gap-2 border-b border-line px-3">
            <Search className="size-4 text-dim" aria-hidden />
            <input
              autoFocus
              value={q}
              onChange={(e) => { setQ(e.target.value); setIdx(0); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setIdx((i) => Math.min(results.length - 1, i + 1)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
                if (e.key === "Enter" && results[sel]) { e.preventDefault(); results[sel].run(); }
              }}
              placeholder="Type a screen, a customer name, an approval…"
              className="h-11 flex-1 bg-transparent text-sm outline-none placeholder:text-dim"
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-activedescendant={results[sel] ? `${listId}-${sel}` : undefined}
              aria-label="Search"
            />
            <Kbd>Esc</Kbd>
          </div>
          <ul ref={listRef} id={listId} role="listbox" className="max-h-[52vh] overflow-y-auto py-1">
            {results.length === 0 && <li className="px-4 py-6 text-center text-[13px] text-muted-foreground">Nothing matches &ldquo;{q}&rdquo;.</li>}
            {groups.map((g) => (
              <li key={g} role="presentation">
                <div className="label-mono px-3 pb-1 pt-2">{g}</div>
                <ul role="presentation">
                  {results.map((c, i) =>
                    c.group !== g ? null : (
                      <li
                        key={c.id}
                        id={`${listId}-${i}`}
                        data-idx={i}
                        role="option"
                        aria-selected={i === sel}
                        onMouseMove={() => setIdx(i)}
                        onClick={() => c.run()}
                        className={cn("flex h-9 cursor-pointer items-center gap-2.5 px-3 text-[13px]", i === sel ? "bg-accent text-foreground" : "text-muted-foreground")}
                      >
                        {c.icon}
                        <span className="flex-1 truncate">{c.label}</span>
                        {c.hint && <span className="truncate font-mono text-[11px] text-dim">{c.hint}</span>}
                        {i === sel && <CornerDownLeft className="size-3.5 text-dim" aria-hidden />}
                      </li>
                    ),
                  )}
                </ul>
              </li>
            ))}
          </ul>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
