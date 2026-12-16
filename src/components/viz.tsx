"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Buna's charts (docs/DESIGN_SYSTEM.md "Charts"), drawn to the data-viz rules: one accent series
 * (2px line, a 10% wash), context and forecast in a muted gray, the target as a dashed reference
 * line that ends in its name and number, solid hairline grids, a crosshair tooltip that lists every
 * value, text in text inks only, and a table twin for screen readers.
 */

export type Point = { t: number; v: number };

/** Width of the element, measured (charts draw in real pixels so text stays crisp). */
function useWidth<T extends HTMLElement>(fallback = 640) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** Monotone cubic path (Fritsch-Carlson): smooth, and never overshoots the data. */
function smoothPath(pts: [number, number][]): string {
  if (pts.length === 0) return "";
  if (pts.length < 3) return pts.map(([x, y], i) => `${i ? "L" : "M"}${x},${y}`).join("");
  const n = pts.length;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    m[i] = dx[i] === 0 ? 0 : (pts[i + 1][1] - pts[i][1]) / dx[i];
  }
  const tan: number[] = [m[0]];
  for (let i = 1; i < n - 1; i++) tan[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  tan[n - 1] = m[n - 2];
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      tan[i] = tan[i + 1] = 0;
      continue;
    }
    const a = tan[i] / m[i];
    const b = tan[i + 1] / m[i];
    const h = a * a + b * b;
    if (h > 9) {
      const s = 3 / Math.sqrt(h);
      tan[i] = s * a * m[i];
      tan[i + 1] = s * b * m[i];
    }
  }
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const h = dx[i] / 3;
    d += `C${x0 + h},${y0 + tan[i] * h} ${x1 - h},${y1 - tan[i + 1] * h} ${x1},${y1}`;
  }
  return d;
}

/** Clean axis ticks: 0, then round steps up to the top. */
function ticks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(Math.round(v * 100) / 100);
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

const fmtNum = (v: number) => Math.round(v).toLocaleString("en-US");
/** "Jan 4", in Addis Ababa time (charts format dates themselves: functions can't cross from the server). */
const addisDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "Africa/Addis_Ababa" });
const dayLabel = (t: number) => addisDay.format(new Date(t));

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const left = Math.min(Math.max(8, x + 12), width - 188);
  return (
    <div className="pointer-events-none absolute z-10 w-44 rounded-xl border border-line bg-popover px-3 py-2 text-[12px] shadow-card" style={{ left, top: Math.max(0, y - 8) }} role="presentation">
      {children}
    </div>
  );
}

function Row({ swatch, value, label, dashed }: { swatch: string; value: string; label: string; dashed?: boolean }) {
  return (
    <div className="flex items-center gap-2 py-0.5">
      <svg width="14" height="6" aria-hidden className="shrink-0">
        <line x1="1" x2="13" y1="3" y2="3" stroke={swatch} strokeWidth="2" strokeDasharray={dashed ? "4 3" : undefined} strokeLinecap="round" />
      </svg>
      <span className="font-semibold tabular-nums text-foreground">{value}</span>
      <span className="truncate text-muted-foreground">{label}</span>
    </div>
  );
}

/**
 * Goal progress over time: customers redeemed so far (accent line and wash), the pace that reaches
 * the target on the deadline (dashed reference), and where Buna expects to land (gray forecast).
 */
export function ProgressChart({
  actual,
  target,
  start,
  deadline,
  forecast,
  label = "Customers redeemed",
  height = 240,
}: {
  actual: Point[];
  target: number;
  start: number;
  deadline: number;
  forecast?: number | null;
  label?: string;
  height?: number;
}) {
  const dateLabel = dayLabel;
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");
  const pad = { l: 36, r: 84, t: 16, b: 28 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const last = actual[actual.length - 1];
  const top = Math.max(target, forecast ?? 0, last?.v ?? 0) * 1.08;
  const yt = ticks(top);
  const ymax = yt[yt.length - 1];
  const x = (t: number) => pad.l + ((t - start) / Math.max(1, deadline - start)) * iw;
  const y = (v: number) => pad.t + ih - (v / ymax) * ih;
  const pacePt = (t: number) => (target * (t - start)) / Math.max(1, deadline - start);
  const line = useMemo(() => smoothPath(actual.map((p) => [x(p.t), y(p.v)])), [actual, width, ymax]); // eslint-disable-line react-hooks/exhaustive-deps
  const area = last ? `${line}L${x(last.t)},${y(0)}L${x(actual[0].t)},${y(0)}Z` : "";
  const xLabels = [start, start + (deadline - start) / 2, deadline];

  // Hover: snap to the nearest day with data (actual), or along the forecast past today.
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const t = start + ((e.clientX - box.left) / box.width) * (deadline - start);
    let best = 0;
    for (let i = 1; i < actual.length; i++) if (Math.abs(actual[i].t - t) < Math.abs(actual[best].t - t)) best = i;
    setHover(t > (last?.t ?? 0) + (deadline - start) * 0.02 && forecast != null ? -1 : best);
  };
  const h = hover === null ? null : hover === -1 ? { t: deadline, v: forecast ?? 0, future: true } : { ...actual[hover], future: false };

  return (
    <div ref={ref} className="relative w-full">
      <svg width={width} height={height} role="img" aria-label={`${label}: ${last ? fmtNum(last.v) : 0} so far against a target of ${target}${forecast != null ? `, heading for about ${fmtNum(forecast)}` : ""}.`}>
        <defs>
          {/* A dot matrix under the line, fading toward the baseline (the accent for what happened, gray for the forecast). */}
          <pattern id={`dots-${gid}`} width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="3" cy="3" r="1.1" fill="var(--series)" />
          </pattern>
          <pattern id={`dots-muted-${gid}`} width="6" height="6" patternUnits="userSpaceOnUse">
            <circle cx="3" cy="3" r="1.1" fill="var(--series-muted)" />
          </pattern>
          <linearGradient id={`fade-${gid}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="white" stopOpacity="0.9" />
            <stop offset="100%" stopColor="white" stopOpacity="0.05" />
          </linearGradient>
          <mask id={`mask-${gid}`} maskContentUnits="userSpaceOnUse">
            <rect x={pad.l} y={pad.t} width={iw} height={ih} fill={`url(#fade-${gid})`} />
          </mask>
        </defs>
        {yt.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={pad.l + iw} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth="1" />
            <text x={pad.l - 8} y={y(v)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
              {fmtNum(v)}
            </text>
          </g>
        ))}
        {xLabels.map((t, i) => (
          <text key={t} x={x(t)} y={height - 8} textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"} className="fill-muted-foreground text-[11px]">
            {dateLabel(t)}
          </text>
        ))}
        {/* Target pace: the reference line, named at its end. */}
        <line x1={x(start)} y1={y(0)} x2={x(deadline)} y2={y(target)} stroke="var(--muted-foreground)" strokeWidth="1.5" strokeDasharray="6 4" />
        <text x={x(deadline) + 8} y={y(target)} dy="0.32em" className="fill-muted-foreground text-[11px]">
          Target {fmtNum(target)}
        </text>
        {/* Forecast: from today to the deadline, in the muted gray, over gray dots. */}
        {last && forecast != null && (
          <>
            <path d={`M${x(last.t)},${y(last.v)}L${x(deadline)},${y(forecast)}L${x(deadline)},${y(0)}L${x(last.t)},${y(0)}Z`} fill={`url(#dots-muted-${gid})`} mask={`url(#mask-${gid})`} />
            <line x1={x(last.t)} y1={y(last.v)} x2={x(deadline)} y2={y(forecast)} stroke="var(--series-muted)" strokeWidth="2" strokeLinecap="round" />
            <circle cx={x(deadline)} cy={y(forecast)} r="4.5" fill="var(--card)" stroke="var(--series-muted)" strokeWidth="2" />
            {Math.abs(y(forecast) - y(target)) > 14 && (
              <text x={x(deadline) + 8} y={y(forecast)} dy="0.32em" className="fill-muted-foreground text-[11px]">
                Forecast {fmtNum(forecast)}
              </text>
            )}
          </>
        )}
        {last && (
          <>
            <path d={area} fill={`url(#dots-${gid})`} mask={`url(#mask-${gid})`} />
            <path d={line} fill="none" stroke="var(--series)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {/* A marker each week, and today's point ringed. */}
            {actual.filter((_, i) => i > 0 && i < actual.length - 1 && i % 7 === 0).map((p) => (
              <circle key={p.t} cx={x(p.t)} cy={y(p.v)} r="4" fill="var(--series)" stroke="var(--card)" strokeWidth="2" />
            ))}
            <circle cx={x(last.t)} cy={y(last.v)} r="8" fill="var(--card)" stroke="var(--series)" strokeWidth="2" />
            <circle cx={x(last.t)} cy={y(last.v)} r="3.5" fill="var(--series)" />
          </>
        )}
        {h && (
          <line x1={x(h.t)} x2={x(h.t)} y1={pad.t} y2={pad.t + ih} stroke="var(--border-strong)" strokeWidth="1" />
        )}
        <rect x={pad.l} y={pad.t} width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)} />
      </svg>
      {h && (
        <Tooltip x={x(h.t)} y={y(h.v)} width={width}>
          <div className="mb-1 text-muted-foreground">{h.future ? `By ${dateLabel(h.t)}` : dateLabel(h.t)}</div>
          {h.future ? <Row swatch="var(--series-muted)" value={fmtNum(h.v)} label="forecast" /> : <Row swatch="var(--series)" value={fmtNum(h.v)} label="redeemed" />}
          <Row swatch="var(--muted-foreground)" value={fmtNum(pacePt(h.t))} label="on pace" dashed />
        </Tooltip>
      )}
      {/* The wrapper is what hides it: a table ignores sr-only's 1px height, so on its own it keeps its
          full height below the chart and makes the whole page scroll into empty space. */}
      <div className="sr-only">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">Day</th>
              <th scope="col">Redeemed so far</th>
              <th scope="col">On pace for the target</th>
            </tr>
          </thead>
          <tbody>
            {actual.map((p) => (
              <tr key={p.t}>
                <td>{dateLabel(p.t)}</td>
                <td>{p.v}</td>
                <td>{Math.round(pacePt(p.t))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** A small trend for a stat tile: the de-emphasis gray, the latest point in the accent. */
export function Sparkline({ values, width = 112, height = 36, label }: { values: number[]; width?: number; height?: number; label: string }) {
  if (values.length < 2) return null;
  const max = Math.max(1, ...values);
  const pts: [number, number][] = values.map((v, i) => [3 + (i / (values.length - 1)) * (width - 6), 3 + (height - 6) * (1 - v / max)]);
  const [lx, ly] = pts[pts.length - 1];
  const d = smoothPath(pts);
  const gid = `spark-${label.length}-${values.length}`;
  return (
    <svg width={width} height={height} role="img" aria-label={label} className="shrink-0 overflow-visible">
      <defs>
        <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="var(--series)" stopOpacity="0.22" />
          <stop offset="100%" stopColor="var(--series)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d}L${pts[pts.length - 1][0]},${height}L${pts[0][0]},${height}Z`} fill={`url(#${gid})`} />
      <path d={d} fill="none" stroke="var(--series)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={lx} cy={ly} r="3" fill="var(--series)" stroke="var(--card)" strokeWidth="1.5" />
    </svg>
  );
}

/** Columns for a short daily series (redemptions per day): 4px rounded tops, one hue, a tooltip on each. */
export function Columns({ data, height = 140, label, highlightLast = true }: { data: { label: string; v: number }[]; height?: number; label: string; highlightLast?: boolean }) {
  const [ref, width] = useWidth<HTMLDivElement>(480);
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 28, r: 4, t: 10, b: 22 };
  const iw = width - pad.l - pad.r;
  const ih = height - pad.t - pad.b;
  const yt = ticks(Math.max(1, ...data.map((d) => d.v)), 3);
  const ymax = yt[yt.length - 1];
  const band = iw / Math.max(1, data.length);
  const bw = Math.min(24, Math.max(4, band - 4));
  const y = (v: number) => pad.t + ih - (v / ymax) * ih;
  return (
    <div ref={ref} className="relative w-full">
      <svg width={width} height={height} role="img" aria-label={`${label}: ${data.map((d) => `${d.label} ${d.v}`).join(", ")}`}>
        {yt.map((v) => (
          <g key={v}>
            <line x1={pad.l} x2={pad.l + iw} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth="1" />
            <text x={pad.l - 6} y={y(v)} dy="0.32em" textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
              {fmtNum(v)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = pad.l + band * i + band / 2;
          const bh = Math.max(d.v > 0 ? 2 : 0, ih - (y(d.v) - pad.t));
          const top = pad.t + ih - bh;
          const isLast = highlightLast && i === data.length - 1;
          const fill = hover === i ? "var(--crema)" : isLast ? "var(--series)" : "var(--series-muted)";
          return (
            <g key={d.label + i} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
              <rect x={cx - band / 2} y={pad.t} width={band} height={ih} fill="transparent" />
              {bh > 0 && <rect x={cx - bw / 2} y={top} width={bw} height={bh} fill={fill} />}
              {(i === 0 || i === data.length - 1 || (data.length > 8 && i === Math.floor(data.length / 2))) && (
                <text x={cx} y={height - 6} textAnchor="middle" className="fill-muted-foreground text-[11px]">
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <Tooltip x={pad.l + band * hover + band / 2} y={y(data[hover].v)} width={width}>
          <div className="mb-1 text-muted-foreground">{data[hover].label}</div>
          <Row swatch="var(--series)" value={fmtNum(data[hover].v)} label="redeemed" />
        </Tooltip>
      )}
    </div>
  );
}

/** One ratio against its whole: a soft track in the same hue, rounded. */
export function Progress({ value, max, className, label }: { value: number; max: number; className?: string; label: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={cn("h-1.5 w-full overflow-hidden bg-series/15", className)} role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
      <div className="h-full bg-series transition-[width] duration-700" style={{ width: `${pct}%`, minWidth: value > 0 ? 4 : 0 }} />
    </div>
  );
}
