import { BarChart3, Bot, Image as ImageIcon, MessageCircle, Sun, Target } from "lucide-react";
import { Corners, LiveDot, ProductWindow } from "@/components/base";
import { Heatmap, StatusPill } from "@/components/charts";

/**
 * The real dashboard's parts (KPI cards, heatmap, live feed) with a sample month of Demo Café,
 * shown in a product window on the landing page. Numbers are example data, labelled as such.
 */
const cells: number[][] = Array.from({ length: 7 }, (_, d) =>
  Array.from({ length: 24 }, (_, h) => {
    if (d >= 5) return h >= 9 && h <= 12 ? (h + d) % 3 : 0;
    if (h >= 14 && h < 17) return [3, 6, 4][h - 14] + ((d * 7 + h) % 3);
    if (h >= 7 && h <= 9) return (d + h) % 2;
    return 0;
  }),
);

const feed = [
  ["19:00", "gate", "sent the daily brief"],
  ["15:12", "staff", "redeemed K7Q-42 · 2-for-1 tea"],
  ["12:00", "gate", "posted to Telegram, Instagram, TikTok"],
  ["11:40", "designer", "rendered 3 images · ማኪያቶ 2 በ1"],
  ["08:02", "analyst", "TikTok brings 4.0× Telegram's redemptions"],
];

function Kpi({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="hatch relative bg-card p-3">
      <Corners />
      <div className="label-mono text-[10px]">{label}</div>
      <div className="mt-2">{children}</div>
    </div>
  );
}

export function ProductDashboard() {
  const nav = [Sun, Target, ImageIcon, BarChart3, MessageCircle, Bot];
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
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="label-mono text-[10px]">Demo Café · Tue Jan 12 · 7:00 PM</div>
            <div className="text-lg tracking-tight">Today</div>
          </div>
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            <LiveDot /> Live
          </span>
        </div>
        <div className="grid grid-cols-2 gap-px border border-line bg-line lg:grid-cols-4">
          <Kpi label="Goal progress">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl leading-none font-medium tracking-tight">41</span>
              <span className="font-mono text-[11px] text-dim">/ 150</span>
            </div>
            <div className="mt-2 h-1 bg-faint">
              <div className="h-1 w-[27%] bg-crema" />
            </div>
            <div className="mt-2">
              <StatusPill status="at_risk" />
            </div>
          </Kpi>
          <Kpi label="Claimed → redeemed">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl leading-none font-medium tracking-tight">41</span>
              <span className="font-mono text-[11px] text-dim">of 66</span>
            </div>
            <div className="mt-2 h-1 bg-faint">
              <div className="h-1 w-[62%] bg-foreground" />
            </div>
          </Kpi>
          <Kpi label="Discount budget">
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl leading-none font-medium tracking-tight">1,230</span>
              <span className="font-mono text-[11px] text-dim">/ 4,000</span>
            </div>
            <div className="relative mt-2 h-1 bg-faint">
              <div className="absolute inset-y-0 left-0 w-[55%] bg-foreground/30" />
              <div className="absolute inset-y-0 left-0 w-[31%] bg-foreground" />
            </div>
          </Kpi>
          <Kpi label="Waiting for your OK">
            <span className="text-2xl leading-none font-medium tracking-tight text-crema">1</span>
            <div className="mt-2 font-mono text-[10px] text-dim">new offer · Fri 3–5 pm</div>
          </Kpi>
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="border border-line bg-card p-3">
            <div className="label-mono mb-2 text-[10px]">Redemptions · last 28 days</div>
            <Heatmap cells={cells} highlight={{ days: [0, 1, 2, 3, 4], start: 14, end: 17 }} compact />
          </div>
          <div className="border border-line bg-card">
            <div className="flex h-8 items-center justify-between border-b border-line px-3">
              <span className="label-mono text-[10px]">Live activity</span>
              <span className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-wider text-good">
                <LiveDot /> listening
              </span>
            </div>
            <ol className="divide-y divide-line">
              {feed.map(([t, who, what]) => (
                <li key={t} className="grid grid-cols-[2.75rem_4.25rem_1fr] gap-2 px-3 py-1.5 text-[11.5px]">
                  <span className="font-mono text-[10px] text-dim">{t}</span>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{who}</span>
                  <span className="truncate text-muted-foreground">{what}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </ProductWindow>
  );
}
