"use client";

import { Check, Moon, Sun } from "lucide-react";
import { PRESETS } from "@/lib/theme-presets";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/utils";

export type Theme = "dark" | "light";

function read(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

function subscribe(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => obs.disconnect();
}

/** The current theme; "light" on the server (the default). */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, read, () => "light");
}

export function setTheme(t: Theme) {
  const el = document.documentElement;
  el.classList.remove("dark", "light");
  el.classList.add(t);
  try {
    localStorage.setItem("buna-theme", t);
  } catch {}
}

export function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  const next = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(next)}
      className={cn("grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground", className)}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      {theme === "dark" ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
    </button>
  );
}

/* ---------------------------------------------------------- colour presets */

function readPreset(): string | null {
  return document.documentElement.dataset.preset ?? null;
}

function subscribePreset(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-preset"] });
  return () => obs.disconnect();
}

export function usePreset(): string | null {
  return useSyncExternalStore(subscribePreset, readPreset, () => null);
}

/** A tweakcn colour preset, or null for Buna's own colours. Kept in this browser only. */
export function setPreset(id: string | null) {
  const el = document.documentElement;
  if (id) el.dataset.preset = id;
  else delete el.dataset.preset;
  try {
    if (id) localStorage.setItem("buna-preset", id);
    else localStorage.removeItem("buna-preset");
  } catch {}
}

function Swatch({ colors }: { colors: string[] }) {
  return (
    <span className="flex h-6 w-full overflow-hidden border border-line" aria-hidden>
      {colors.map((c, i) => (
        <span key={i} className={i === 0 ? "flex-[2]" : "flex-1"} style={{ background: c }} />
      ))}
    </span>
  );
}

/** Light or dark, and one of the colour presets. Changes apply at once. */
export function ThemePicker() {
  const theme = useTheme();
  const preset = usePreset();
  const options = [{ id: null as string | null, label: "Buna", light: ["#fafaf8", "#c4501a", "#f0f0ec", "#17171a"], dark: ["#0f0f10", "#f08a4b", "#1f1f22", "#ededee"] }, ...PRESETS];
  return (
    <div className="space-y-5">
      <div>
        <div className="mb-2 text-[13px] font-semibold">Mode</div>
        <div className="inline-flex border border-line" role="radiogroup" aria-label="Light or dark">
          {(["light", "dark"] as const).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={theme === t} onClick={() => setTheme(t)} className={cn("inline-flex h-9 items-center gap-2 px-4 text-[13px] capitalize transition-colors", theme === t ? "bg-foreground text-background" : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
              {t === "dark" ? <Moon className="size-3.5" aria-hidden /> : <Sun className="size-3.5" aria-hidden />}
              {t}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <span className="text-[13px] font-semibold">Colours</span>
          <span className="text-[12px] text-muted-foreground">
            Presets from{" "}
            <a href="https://tweakcn.com" target="_blank" rel="noreferrer" className="underline underline-offset-4 hover:text-foreground">
              tweakcn
            </a>
            . Saved in this browser.
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" role="radiogroup" aria-label="Colour theme">
          {options.map((o) => {
            const on = (preset ?? null) === o.id;
            return (
              <button key={o.id ?? "buna"} type="button" role="radio" aria-checked={on} onClick={() => setPreset(o.id)} className={cn("relative flex flex-col gap-2 border p-2.5 text-left transition-colors", on ? "border-foreground" : "border-line hover:border-foreground/40")}>
                <Swatch colors={theme === "dark" ? o.dark : o.light} />
                <span className="flex items-center justify-between gap-2 text-[13px]">
                  <span className="truncate">{o.label}</span>
                  {on && <Check className="size-3.5 shrink-0" aria-hidden />}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
