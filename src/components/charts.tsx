import type { ReactNode } from "react";
import { Check, CircleAlert, X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Small, accessible chart parts. One hue (roast) on a same-ramp track; figures in text ink;
 * native tooltips on hover; status always ships with an icon and a label.
 */

const BAR = "#4a2c1d";
const BAR_LIGHT = "#b98d6a";
const TRACK = "#efe3d3";

export function Meter({ value, max, label, title, target }: { value: number; max: number; label?: ReactNode; title?: string; target?: number }) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const tpct = target !== undefined && max > 0 ? Math.min(100, (target / max) * 100) : null;
  return (
    <div title={title ?? `${value} of ${max}`}>
      <div className="relative h-3 w-full rounded-full" style={{ backgroundColor: TRACK }} role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={title ?? `${value} of ${max}`}>
        <div className="h-3 rounded-full transition-[width] duration-700" style={{ width: `${pct}%`, backgroundColor: BAR, minWidth: value > 0 ? 8 : 0 }} />
        {tpct !== null && <div className="absolute -top-1 h-5 w-0.5 rounded bg-cherry" style={{ left: `${tpct}%` }} aria-hidden />}
      </div>
      {label && <div className="mt-1.5 text-xs text-muted-foreground">{label}</div>}
    </div>
  );
}

export type MeterRow = { name: string; value: number; figure: string; title?: string };

export function MeterList({ rows, max }: { rows: MeterRow[]; max?: number }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 text-sm max-sm:grid-cols-[1fr_auto]" title={r.title ?? `${r.name}: ${r.figure}`}>
          <span className="truncate text-espresso">{r.name}</span>
          <div className="h-2.5 rounded-full max-sm:order-3 max-sm:col-span-2" style={{ backgroundColor: TRACK }}>
            <div className="h-2.5 rounded-full" style={{ width: `${Math.min(100, (r.value / top) * 100)}%`, backgroundColor: BAR, minWidth: r.value > 0 ? 6 : 0 }} />
          </div>
          <span className="tabular-nums text-espresso">{r.figure}</span>
        </li>
      ))}
    </ul>
  );
}

/** A funnel for one platform: opens → claims → redeemed, each bar relative to opens. */
export function Funnel({ name, opens, claims, redeemed, extra }: { name: string; opens: number; claims: number; redeemed: number; extra?: ReactNode }) {
  const top = Math.max(1, opens, claims, redeemed);
  const steps = [
    { label: "Opened the offer", value: opens, color: BAR_LIGHT },
    { label: "Claimed a code", value: claims, color: "#7a4e33" },
    { label: "Redeemed at the counter", value: redeemed, color: BAR },
  ];
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="font-sans text-sm font-semibold tracking-normal">{name}</h3>
        {extra}
      </div>
      <ol className="space-y-2">
        {steps.map((s, i) => (
          <li key={s.label} title={`${name}: ${s.label.toLowerCase()} ${s.value}`}>
            <div className="mb-0.5 flex justify-between text-xs text-muted-foreground">
              <span>{s.label}</span>
              <span className="tabular-nums font-medium text-espresso">
                {s.value}
                {i > 0 && steps[i - 1].value > 0 ? <span className="ml-1 font-normal text-muted-foreground">({Math.round((s.value / steps[i - 1].value) * 100)}%)</span> : null}
              </span>
            </div>
            <div className="h-2.5 rounded-full" style={{ backgroundColor: TRACK }}>
              <div className="h-2.5 rounded-full" style={{ width: `${(s.value / top) * 100}%`, backgroundColor: s.color, minWidth: s.value > 0 ? 6 : 0 }} />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

const STATUS = {
  on_track: { Icon: Check, label: "On track", cls: "bg-[#e7f4ec] text-good ring-good/30" },
  at_risk: { Icon: CircleAlert, label: "At risk", cls: "bg-[#fdf3e3] text-warn ring-warn/30" },
  off_track: { Icon: X, label: "Off track", cls: "bg-[#fbeef0] text-bad ring-bad/30" },
} as const;

export function StatusPill({ status, className }: { status: keyof typeof STATUS; className?: string }) {
  const s = STATUS[status];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1", s.cls, className)}>
      <s.Icon className="size-3.5" aria-hidden />
      {s.label}
    </span>
  );
}

/** Probability as a thin dial-free bar with the 70% replan line marked. */
export function Likelihood({ probability }: { probability: number }) {
  const pct = Math.round(probability * 100);
  return (
    <div title={`${pct}% likely to reach the target. Below 70% at a checkpoint, Buna replans.`}>
      <div className="flex items-baseline justify-between text-xs text-muted-foreground">
        <span>Likelihood of reaching the target</span>
        <span className="font-heading text-lg text-espresso tabular-nums">{pct}%</span>
      </div>
      <div className="relative mt-1 h-2 rounded-full" style={{ backgroundColor: TRACK }}>
        <div className="h-2 rounded-full" style={{ width: `${pct}%`, backgroundColor: probability >= 0.7 ? "#1f7a4d" : probability >= 0.2 ? "#a15c07" : "#a3243a" }} />
        <div className="absolute -top-1 h-4 w-px bg-espresso/50" style={{ left: "70%" }} aria-hidden />
      </div>
      <div className="mt-0.5 text-right text-[10px] text-muted-foreground">replan line 70%</div>
    </div>
  );
}
