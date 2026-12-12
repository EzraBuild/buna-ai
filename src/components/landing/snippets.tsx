import { ArrowRight, Check, CornerDownRight } from "lucide-react";
import type { ReactNode } from "react";
import { PlatformGlyph, type PlatformKey } from "@/components/platform-glyph";
import { cn } from "@/lib/utils";

/** Small pieces of real Buna UI, used on the landing page to show instead of tell. */

export function Chip({ children, solid, dashed, className }: { children: ReactNode; solid?: boolean; dashed?: boolean; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 border px-2 font-mono text-[11px] whitespace-nowrap", solid ? "border-foreground bg-foreground text-background" : "border-line-strong text-muted-foreground", dashed && "border-dashed", className)}>
      {children}
    </span>
  );
}

export function Flow({ steps, active }: { steps: string[]; active?: number }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {steps.map((s, i) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <Chip solid={i === (active ?? 0)}>{s}</Chip>
          {i < steps.length - 1 && <ArrowRight className="size-3 text-dim" aria-hidden />}
        </span>
      ))}
    </div>
  );
}

export function CodeChip({ redeemed }: { redeemed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Chip className={redeemed ? "line-through decoration-dim" : "text-foreground"}>K7Q-42</Chip>
      <ArrowRight className="size-3 text-dim" aria-hidden />
      <span className="inline-flex h-6 items-center gap-1 border border-crema/50 bg-crema/10 px-2 font-mono text-[11px] uppercase tracking-wider text-crema">
        <Check className="size-3" aria-hidden /> redeemed
      </span>
    </span>
  );
}

export function Bar({ value, max, marker, accent, label }: { value: number; max: number; marker?: number; accent?: boolean; label?: ReactNode }) {
  return (
    <div className="w-full">
      <div className="relative h-1.5 bg-faint">
        <div className={cn("h-1.5", accent ? "bg-crema" : "bg-foreground")} style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
        {marker !== undefined && <span className="absolute -top-1 h-3.5 w-px bg-foreground/70" style={{ left: `${(marker / max) * 100}%` }} aria-hidden />}
      </div>
      {label && <div className="mt-1.5 flex justify-between font-mono text-[10px] text-dim">{label}</div>}
    </div>
  );
}

export function PlatformRow({ done = ["TELEGRAM", "FACEBOOK", "INSTAGRAM", "TIKTOK"] as PlatformKey[], all = ["TELEGRAM", "FACEBOOK", "INSTAGRAM", "TIKTOK"] as PlatformKey[] }: { done?: PlatformKey[]; all?: PlatformKey[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map((p) => (
        <span key={p} className={cn("inline-flex h-7 items-center gap-1.5 border px-2 font-mono text-[11px]", done.includes(p) ? "border-line-strong text-foreground" : "border-dashed border-line text-dim")}>
          <PlatformGlyph platform={p} className="size-3.5" />
          {done.includes(p) ? <Check className="size-3 text-good" aria-label="posted" /> : <span className="text-dim">kit</span>}
        </span>
      ))}
    </div>
  );
}

/** A Telegram message bubble, from the bot or from the owner. */
export function Bubble({ children, from = "buna", time, buttons, className }: { children: ReactNode; from?: "buna" | "owner"; time?: string; buttons?: string[]; className?: string }) {
  return (
    <div className={cn("flex", from === "owner" ? "justify-end" : "justify-start", className)}>
      <div className={cn("max-w-[92%] border px-3 py-2 text-[12.5px] leading-snug", from === "owner" ? "border-foreground bg-foreground text-background" : "border-line-strong bg-background text-foreground")}>
        <div className="whitespace-pre-wrap">{children}</div>
        {buttons && (
          <div className="mt-2 grid gap-1" style={{ gridTemplateColumns: `repeat(${buttons.length}, minmax(0, 1fr))` }}>
            {buttons.map((b) => (
              <span key={b} className="border border-line-strong py-1 text-center font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                {b}
              </span>
            ))}
          </div>
        )}
        {time && <div className={cn("mt-1 text-right font-mono text-[10px]", from === "owner" ? "text-background/60" : "text-dim")}>{time}</div>}
      </div>
    </div>
  );
}

export function SpecRows({ rows, className }: { rows: [string, ReactNode][]; className?: string }) {
  return (
    <dl className={cn("divide-y divide-line border border-line", className)}>
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-3 px-3 py-1.5 text-[12.5px]">
          <dt className="label-mono pt-px">{k}</dt>
          <dd className="min-w-0">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Diff({ lines }: { lines: { sign: "+" | "-" | "~"; text: string }[] }) {
  return (
    <ul className="space-y-1 border border-line bg-background p-3 font-mono text-[11.5px]">
      {lines.map((l, i) => (
        <li key={i} className={cn("flex gap-2", l.sign === "+" ? "text-good" : l.sign === "-" ? "text-bad" : "text-muted-foreground")}>
          <span aria-hidden>{l.sign}</span>
          <span>{l.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function Because({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-2 text-[12.5px] text-muted-foreground">
      <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-dim" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

export function MiniBars({ rows }: { rows: { name: string; value: number; label: string; platform?: PlatformKey }[] }) {
  const max = Math.max(...rows.map((r) => r.value));
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[5.5rem_1fr_2.5rem] items-center gap-2 font-mono text-[11px]">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            {r.platform && <PlatformGlyph platform={r.platform} className="size-3" />}
            {r.name}
          </span>
          <span className="h-1.5 bg-faint">
            <span className="block h-1.5 bg-foreground" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="text-right">{r.label}</span>
        </li>
      ))}
    </ul>
  );
}
