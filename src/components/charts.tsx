import type { ReactNode } from "react";
import { Check, CircleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Chart parts in the Buna system: one ink (foreground) on a faint track, crema only for
 * the goal, figures in text ink, hover tooltips, and status that always carries an icon and a word.
 */

export function Meter({ value, max, label, title, target, accent = false, className }: { value: number; max: number; label?: ReactNode; title?: string; target?: number; accent?: boolean; className?: string }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const tpct = target !== undefined && max > 0 ? Math.min(100, (target / max) * 100) : null;
  const name = title ?? `${value} of ${max}`;
  return (
    <div title={name} className={className}>
      <div className="relative h-1.5 w-full bg-faint" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={name}>
        <div className={cn("h-1.5 transition-[width] duration-700", accent ? "bg-crema" : "bg-foreground")} style={{ width: `${pct}%`, minWidth: value > 0 ? 4 : 0 }} />
        {tpct !== null && <div className="absolute -top-1 h-3.5 w-px bg-foreground/70" style={{ left: `${tpct}%` }} aria-hidden />}
      </div>
      {label && <div className="mt-1.5 text-xs text-muted-foreground">{label}</div>}
    </div>
  );
}

/** A segmented "ticks" meter, like Doorknock's 2/15 today. */
export function Ticks({ value, max, className }: { value: number; max: number; className?: string }) {
  return (
    <span className={cn("inline-flex gap-[3px]", className)} role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={`${value} of ${max}`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={cn("h-2 w-1.5 border", i < value ? "border-foreground bg-foreground" : "border-line-strong")} />
      ))}
    </span>
  );
}

export type MeterRow = { name: string; value: number; figure: string; title?: string };

export function MeterList({ rows, max }: { rows: MeterRow[]; max?: number }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 text-[13px] max-sm:grid-cols-[1fr_auto]" title={r.title ?? `${r.name}: ${r.figure}`}>
          <span className="truncate">{r.name}</span>
          <div className="h-1.5 bg-faint max-sm:order-3 max-sm:col-span-2">
            <div className="h-1.5 bg-foreground" style={{ width: `${Math.min(100, (r.value / top) * 100)}%`, minWidth: r.value > 0 ? 4 : 0 }} />
          </div>
          <span className="font-mono text-xs tabular-nums">{r.figure}</span>
        </li>
      ))}
    </ul>
  );
}

/** A funnel for one platform: opens → claims → redeemed, each bar relative to the largest step. */
export function Funnel({ name, opens, claims, redeemed, extra, icon }: { name: string; opens: number; claims: number; redeemed: number; extra?: ReactNode; icon?: ReactNode }) {
  const top = Math.max(1, opens, claims, redeemed);
  const steps = [
    { label: "Opened", value: opens, cls: "bg-foreground/35" },
    { label: "Claimed", value: claims, cls: "bg-foreground/65" },
    { label: "Redeemed", value: redeemed, cls: "bg-foreground" },
  ];
  return (
    <div className="min-w-0 border border-line bg-card p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-medium tracking-normal">
          {icon}
          {name}
        </h3>
        {extra}
      </div>
      <ol className="space-y-2.5">
        {steps.map((s, i) => (
          <li key={s.label} title={`${name}: ${s.label.toLowerCase()} ${s.value}`}>
            <div className="mb-1 flex justify-between font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              <span>{s.label}</span>
              <span className="tabular-nums text-foreground">
                {s.value}
                {i > 0 && steps[i - 1].value > 0 ? <span className="ml-1.5 text-dim">{Math.round((s.value / steps[i - 1].value) * 100)}%</span> : null}
              </span>
            </div>
            <div className="h-1.5 bg-faint">
              <div className={cn("h-1.5", s.cls)} style={{ width: `${(s.value / top) * 100}%`, minWidth: s.value > 0 ? 4 : 0 }} />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

const STATUS = {
  on_track: { Icon: Check, label: "On track", cls: "border-good/30 bg-good/15 text-good" },
  at_risk: { Icon: CircleAlert, label: "At risk", cls: "border-warn/30 bg-warn/15 text-warn" },
  off_track: { Icon: X, label: "Off track", cls: "border-bad/30 bg-bad/15 text-bad" },
} as const;
export type GoalStatus = keyof typeof STATUS;

export function StatusPill({ status, className }: { status: GoalStatus; className?: string }) {
  const s = STATUS[status];
  return (
    <span className={cn("inline-flex h-5 items-center gap-1 rounded-[2px] border px-1.5 text-[11px] font-medium whitespace-nowrap", s.cls, className)}>
      <s.Icon className="size-3" aria-hidden />
      {s.label}
    </span>
  );
}

/** Probability as a thin bar with the 70% replan line marked. */
export function Likelihood({ probability, compact = false }: { probability: number; compact?: boolean }) {
  const pct = Math.round(probability * 100);
  const cls = probability >= 0.7 ? "bg-good" : probability >= 0.4 ? "bg-warn" : "bg-bad";
  return (
    <div title={`${pct}% likely to reach the target. Below 70% at a checkpoint, Buna replans.`}>
      {!compact && (
        <div className="flex items-baseline justify-between">
          <span className="label-mono">Likely to reach the target</span>
          <span className="font-mono text-sm tabular-nums">{pct}%</span>
        </div>
      )}
      <div className="relative mt-1.5 h-1.5 bg-faint">
        <div className={cn("h-1.5", cls)} style={{ width: `${pct}%` }} />
        <div className="absolute -top-1 h-3.5 w-px bg-foreground/70" style={{ left: "70%" }} aria-hidden />
        <span className="absolute top-3 font-mono text-[10px] text-dim" style={{ left: "70%", transform: "translateX(-50%)" }} aria-hidden>
          70
        </span>
      </div>
      {!compact && <div className="h-3" />}
    </div>
  );
}

/**
 * Redemptions by weekday and hour. One ink, five steps; the goal's window is outlined in crema,
 * so the slow afternoons Buna is filling stand out. A table view sits behind "Table view".
 */
export function Heatmap({ cells, from = 6, to = 22, highlight, caption = "Redemptions by day and hour", compact = false }: { cells: number[][]; from?: number; to?: number; highlight?: { days: number[]; start: number; end: number } | null; caption?: string; compact?: boolean }) {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const hours = Array.from({ length: to - from }, (_, i) => from + i);
  const max = Math.max(1, ...cells.flat());
  const level = (v: number) => (v <= 0 ? 0 : Math.min(5, Math.ceil((v / max) * 5)));
  const shade = ["bg-faint", "bg-foreground/[0.14]", "bg-foreground/[0.28]", "bg-foreground/[0.48]", "bg-foreground/[0.72]", "bg-foreground"];
  const inWindow = (d: number, h: number) => Boolean(highlight && highlight.days.includes(d) && h >= highlight.start && h < highlight.end);
  const hourLabel = (h: number) => (h === 12 ? "12p" : h > 12 ? `${h - 12}p` : `${h}a`);
  const total = cells.flat().reduce((a, b) => a + b, 0);
  return (
    <div className="min-w-0">
      <div className="overflow-x-auto no-scrollbar">
        <div className="inline-grid min-w-full gap-[3px]" style={{ gridTemplateColumns: `2.25rem repeat(${hours.length}, minmax(14px, 1fr))` }} aria-hidden>
          <span />
          {hours.map((h) => (
            <span key={h} className="text-center font-mono text-[10px] text-dim">
              {h % 3 === 0 ? hourLabel(h) : ""}
            </span>
          ))}
          {days.map((d, di) => (
            <div key={d} className="contents">
              <span className="font-mono text-[10px] leading-[18px] text-dim">{d}</span>
              {hours.map((h) => {
                const v = cells[di]?.[h] ?? 0;
                const w = inWindow(di, h);
                return (
                  <span key={h} className="group relative">
                    <span className={cn("block h-[18px]", shade[level(v)], w && "outline-1 -outline-offset-1 outline-crema/80")} />
                    <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-1 hidden -translate-x-1/2 whitespace-nowrap border border-line-strong bg-popover px-2 py-1 font-mono text-[11px] text-popover-foreground group-hover:block">
                      {d} {hourLabel(h)} · {v} redeemed{w ? " · goal window" : ""}
                    </span>
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-dim">
        {highlight ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 outline-1 -outline-offset-1 outline-crema" /> goal window
          </span>
        ) : (
          <span />
        )}
        <span className="inline-flex items-center gap-1">
          less
          {shade.map((s, i) => (
            <span key={i} className={cn("size-2.5", s)} />
          ))}
          more
        </span>
      </div>
      {!compact && (
      <details className="mt-2 text-xs">
        <summary className="label-mono cursor-pointer">Table view</summary>
        <table className="mt-2 w-full font-mono text-[11px]">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className="text-left font-normal text-dim">Day</th>
              <th scope="col" className="text-right font-normal text-dim">Redeemed</th>
              <th scope="col" className="text-right font-normal text-dim">Busiest hour</th>
            </tr>
          </thead>
          <tbody>
            {days.map((d, di) => {
              const row = cells[di] ?? [];
              const sum = row.reduce((a, b) => a + b, 0);
              const peak = row.reduce((best, v, h) => (v > (row[best] ?? 0) ? h : best), 0);
              return (
                <tr key={d}>
                  <td>{d}</td>
                  <td className="text-right tabular-nums">{sum}</td>
                  <td className="text-right">{sum ? hourLabel(peak) : "-"}</td>
                </tr>
              );
            })}
            <tr className="border-t border-line">
              <td>Total</td>
              <td className="text-right tabular-nums">{total}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </details>
      )}
    </div>
  );
}
