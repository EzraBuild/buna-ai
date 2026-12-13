import { BarChart3, Bot, Image as ImageIcon, MessageCircle, Sun, Target } from "lucide-react";
import { Corners, ProductWindow } from "@/components/base";
import { StatusPill } from "@/components/charts";
import { Progress, ProgressChart, Sparkline, type Point } from "@/components/viz";

/**
 * The real Today screen's parts (the four tiles, progress toward the goal with its forecast, and
 * "Needs you") with a sample month of Demo Café, in a product window on the landing page.
 * Numbers are example data, labelled as such.
 */
const DAY = 86_400_000;
const start = Date.UTC(2027, 0, 4); // Mon 4 Jan
const deadline = Date.UTC(2027, 1, 15); // Mon 15 Feb
// Customers redeemed in the goal's hours each day, Mon 4 Jan to Tue 19 Jan (weekends quiet).
const perDay = [2, 3, 2, 4, 3, 0, 0, 3, 4, 3, 5, 4, 0, 0, 4, 4];
const actual: Point[] = perDay.reduce<Point[]>((acc, n, i) => [...acc, { t: start + i * DAY, v: (acc[i - 1]?.v ?? 0) + n }], []);
const week = perDay.slice(-7).reduce((a, b) => a + b, 0);

function Tile({ label, value, unit, foot, trend, children }: { label: string; value: string; unit?: string; foot?: string; trend?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="relative isolate flex min-w-0 flex-col bg-card p-3">
      <span className="dot-field" aria-hidden />
      <Corners />
      <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1">
          <span className="text-xl leading-none font-semibold tracking-tight">{value}</span>
          {unit && <span className="truncate text-[11px] text-muted-foreground">{unit}</span>}
        </div>
        {trend}
      </div>
      {children}
      {foot && <div className="mt-2 truncate text-[11px] text-muted-foreground">{foot}</div>}
    </div>
  );
}

export function ProductDashboard() {
  const nav = [Sun, Target, ImageIcon, BarChart3, MessageCircle, Bot];
  const progress = actual[actual.length - 1].v;
  return (
    <ProductWindow title="buna · today · Demo Café (example month)" className="select-none" bodyClassName="flex">
      <div className="hidden w-11 shrink-0 flex-col items-center gap-3 border-r border-line py-3 sm:flex" aria-hidden>
        {nav.map((I, i) => (
          <span key={i} className={`relative grid size-7 place-items-center ${i === 0 ? "bg-accent text-foreground" : "text-dim"}`}>
            {i === 0 && <span className="absolute inset-y-1 left-0 w-0.5 bg-crema" />}
            <I className="size-3.5" />
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1 p-3 sm:p-4" aria-label="Example dashboard">
        <div className="mb-3">
          <div className="text-lg tracking-tight">Good afternoon</div>
          <div className="truncate text-[12px] text-muted-foreground">
            Buna is working on: <span className="text-foreground">My afternoons are empty. I want more people between 2 and 5.</span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-px border border-line bg-line lg:grid-cols-4">
          <Tile label="Goal progress" value={String(progress)} unit="of 90 customers" foot="58% likely by Feb 15" trend={<StatusPill status="at_risk" />}>
            <Progress value={progress} max={90} className="mt-2" label={`${progress} of 90 customers`} />
          </Tile>
          <Tile label="Customers this week" value={String(week)} unit="redeemed" foot="+4 vs the week before" trend={<Sparkline values={perDay.slice(-14)} width={72} height={24} label="Customers per day, last 14 days" />} />
          <Tile label="Codes claimed → redeemed" value="62%" unit="41 of 66" foot="+3 claimed and +2 redeemed today" />
          <Tile label="Discount budget" value="1,230" unit="of 4,000 birr spent" foot="1,770 birr not yet committed">
            <Progress value={1230} max={4000} className="mt-2" label="1,230 of 4,000 birr spent" />
          </Tile>
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="min-w-0 border border-line bg-card p-3">
            <div className="text-[12px] font-medium">Progress toward the goal</div>
            <div className="mb-1 text-[11px] text-muted-foreground">90 extra customers by Feb 15, counted by codes redeemed in the goal&apos;s hours.</div>
            <ProgressChart actual={actual} target={90} start={start} deadline={deadline} forecast={84} height={170} />
          </div>
          <div className="border border-line bg-card">
            <div className="border-b border-line px-3 py-2">
              <div className="text-[12px] font-medium">Needs you</div>
              <div className="text-[11px] text-muted-foreground">1 decision waiting</div>
            </div>
            <div className="space-y-2 px-3 py-3">
              <div className="flex items-start justify-between gap-2">
                <span className="text-[12px] font-medium">New offer: 2-for-1 tea</span>
                <span className="shrink-0 border border-line px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">up to 600 birr</span>
              </div>
              <p className="text-[11px] leading-relaxed text-muted-foreground">Fri 3–5 pm, for the slow window. Bring a friend: two teas for the price of one. Ends Feb 5.</p>
              <div className="flex gap-2" aria-hidden>
                <span className="inline-flex h-7 items-center bg-crema px-3 text-[11px] font-medium text-crema-foreground">Approve</span>
                <span className="inline-flex h-7 items-center border border-line-strong px-3 text-[11px]">No</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </ProductWindow>
  );
}
