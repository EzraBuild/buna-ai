"use client";

import { useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Bar, Because, Bubble, Chip, CodeChip, Diff, Flow, PlatformRow, SpecRows } from "./snippets";

type Step = { key: string; title: string; phase: "Hiring" | "The loop" | "Review"; owner?: boolean; body: string; ui: React.ReactNode };

const STEPS: Step[] = [
  {
    key: "job",
    title: "The job",
    phase: "Hiring",
    body: "You say what you want, in your own words, here or in Telegram.",
    ui: (
      <div className="space-y-2">
        <Bubble from="owner" time="09:12">My afternoons are empty. I want more people in between 2 and 5.</Bubble>
        <Bubble time="09:12">Got it. Why does this matter right now: rent, idle staff, or a new item? And is anything off limits, like an item you never discount?</Bubble>
      </div>
    ),
  },
  {
    key: "why",
    title: "The why",
    phase: "Hiring",
    body: "Buna asks why it matters and what's off limits, like a good new hire would.",
    ui: (
      <div className="space-y-3">
        <Bubble from="owner" time="09:14">Rent went up and my staff are idle after lunch. Never discount injera firfir.</Bubble>
        <SpecRows rows={[["Why", "Rent went up; staff idle after lunch"], ["Off limits", "Never discount injera firfir"]]} />
      </div>
    ),
  },
  {
    key: "measure",
    title: "The measure",
    phase: "Hiring",
    owner: true,
    body: "A target you can count, a deadline and a discount budget. Nothing starts until you agree.",
    ui: (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-4">
          {[
            ["Target", "150 extra"],
            ["Counted", "Mon–Fri 2–5 pm"],
            ["By", "Jan 31"],
            ["Budget", "4,000 birr"],
          ].map(([k, v]) => (
            <div key={k} className="bg-background p-3">
              <div className="label-mono">{k}</div>
              <div className="mt-1 text-sm">{v}</div>
            </div>
          ))}
        </div>
        <p className="text-[12.5px] text-muted-foreground">Counted by codes redeemed at your counter, so every customer is real.</p>
        <div className="flex gap-2">
          <Chip solid>Agree</Chip>
          <Chip>Change it</Chip>
        </div>
      </div>
    ),
  },
  {
    key: "baseline",
    title: "The baseline",
    phase: "Hiring",
    body: "Buna reads your accounts and numbers, and pushes back on a target it can't reach.",
    ui: (
      <div className="space-y-3">
        <SpecRows rows={[["Telegram", "640 channel members"], ["Instagram", "1,100 followers"], ["Owner says", "about 20 customers a day, 2–5 pm"]]} />
        <Bubble time="09:18">From what I can see, 150 is a stretch: I expect about 95–130. Keep 150, or aim for 120?</Bubble>
      </div>
    ),
  },
  {
    key: "plan",
    title: "The plan",
    phase: "The loop",
    owner: true,
    body: "The Manager writes its own plan as typed data. Code checks it; you approve it once.",
    ui: (
      <div className="space-y-3">
        <SpecRows
          rows={[
            ["Idea", "A tea offer in the slow window, posted where redemptions are best"],
            ["Next 14 days", "10 posts · Telegram 4 · Instagram 3 · TikTok 3"],
            ["Offer", "2-for-1 tea, Mon–Fri 3–5 pm · up to 2,400 birr"],
            ["Checkpoints", "Dec 19: 15 · Dec 26: 30 · Jan 2: 45"],
          ]}
        />
        <div className="flex gap-2">
          <Chip solid>Approve the plan</Chip>
          <Chip>Ask for changes</Chip>
        </div>
      </div>
    ),
  },
  {
    key: "work",
    title: "The work",
    phase: "The loop",
    body: "Specialists write, design and post. Prices and offers are filled in by code from your menu.",
    ui: (
      <div className="space-y-3">
        <Flow steps={["draft", "you approve", "posted 12:00"]} active={2} />
        <PlatformRow />
        <div className="border border-line bg-background p-3 font-mono text-[11.5px] text-muted-foreground">
          Afternoon break? 2-for-1 tea, Mon–Fri 3–5 pm. <span className="text-foreground">{"{price:tea}"}</span> <span className="text-dim">→</span> <span className="text-foreground">30 birr</span>
        </div>
      </div>
    ),
  },
  {
    key: "track",
    title: "Track",
    phase: "The loop",
    body: "Every day: redeemed codes against the target, and how likely the goal is.",
    ui: (
      <div className="space-y-4">
        <div className="flex items-baseline gap-2">
          <span className="text-4xl font-medium tracking-tight">41</span>
          <span className="font-mono text-sm text-dim">/ 150</span>
          <span className="ml-auto inline-flex h-5 items-center border border-warn/30 bg-warn/15 px-1.5 text-[11px] text-warn">At risk</span>
        </div>
        <Bar value={41} max={150} accent />
        <div>
          <div className="mb-1 flex justify-between font-mono text-[10px] text-dim">
            <span>62% likely</span>
            <span>replan line 70%</span>
          </div>
          <Bar value={62} max={100} marker={70} />
        </div>
        <CodeChip redeemed />
      </div>
    ),
  },
  {
    key: "replan",
    title: "Replan",
    phase: "The loop",
    body: "Behind at a checkpoint? Buna changes the plan, tells you why, and never more than once a day.",
    ui: (
      <div className="space-y-3">
        <div className="flex items-center gap-2 font-mono text-[11px] text-dim">
          <span className="text-foreground">v2 → v3</span> · behind at a checkpoint · Jan 9
        </div>
        <Diff
          lines={[
            { sign: "-", text: "Thu 3 pm offer post · Instagram" },
            { sign: "+", text: "Thu 3 pm offer post · TikTok" },
            { sign: "~", text: "Fri: fasting-menu post moves to 8 am" },
          ]}
        />
        <Because>Instagram claims aren&apos;t turning into visits; TikTok&apos;s are, 4 times as often.</Because>
      </div>
    ),
  },
  {
    key: "review",
    title: "The review",
    phase: "Review",
    owner: true,
    body: "At the deadline: the result against the measure, what worked, and the next goal for you to approve.",
    ui: (
      <div className="space-y-3">
        <div className="flex items-baseline gap-2">
          <span className="text-4xl font-medium tracking-tight">142</span>
          <span className="font-mono text-sm text-dim">of 150 · 95%</span>
        </div>
        <ul className="space-y-1 text-[12.5px] text-muted-foreground">
          <li>+ TikTok brought the most customers per post</li>
          <li>+ 3–4 pm beat 2–3 pm on every weekday</li>
          <li>− Instagram offer posts rarely turned into visits</li>
        </ul>
        <Bubble buttons={["Approve", "Change", "No"]}>Next goal: 60 extra Saturday-breakfast customers by Mar 15, within 3,000 birr.</Bubble>
      </div>
    ),
  },
];

export function LoopStepper() {
  const [i, setI] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const step = STEPS[i];
  const move = (n: number) => {
    const next = (n + STEPS.length) % STEPS.length;
    setI(next);
    refs.current[next]?.focus();
  };
  return (
    <div className="grid border border-line lg:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
      <div role="tablist" aria-orientation="vertical" aria-label="The goal loop" className="flex overflow-x-auto no-scrollbar border-b border-line lg:flex-col lg:border-b-0 lg:border-r">
        {STEPS.map((s, k) => (
          <button
            key={s.key}
            ref={(el) => {
              refs.current[k] = el;
            }}
            role="tab"
            id={`loop-tab-${s.key}`}
            aria-selected={k === i}
            aria-controls="loop-panel"
            tabIndex={k === i ? 0 : -1}
            onClick={() => setI(k)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowRight") {
                e.preventDefault();
                move(k + 1);
              }
              if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
                e.preventDefault();
                move(k - 1);
              }
              if (e.key === "Home") move(0);
              if (e.key === "End") move(STEPS.length - 1);
            }}
            className={cn(
              "relative flex shrink-0 items-center gap-3 border-line px-4 py-2.5 text-left text-[13px] transition-colors max-lg:border-r lg:border-b lg:last:border-b-0",
              k === i ? "bg-accent text-foreground" : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
            )}
          >
            {k === i && <span className="absolute inset-y-0 left-0 w-0.5 bg-crema max-lg:inset-x-0 max-lg:top-auto max-lg:h-0.5 max-lg:w-auto" aria-hidden />}
            <span className="font-mono text-[11px] text-dim">{String(k + 1).padStart(2, "0")}</span>
            <span className="whitespace-nowrap">{s.title}</span>
            {s.owner && <span className="ml-auto font-mono text-[9px] uppercase tracking-wider text-crema max-lg:hidden">your ok</span>}
          </button>
        ))}
      </div>
      <div id="loop-panel" role="tabpanel" aria-labelledby={`loop-tab-${step.key}`} className="grid min-h-[380px] gap-6 p-5 sm:p-6 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div key={`t-${step.key}`} className="animate-rise">
          <div className="label-mono">
            {step.phase} · {String(i + 1).padStart(2, "0")} / 09
          </div>
          <h3 className="mt-2 text-2xl tracking-tight">{step.title}</h3>
          <p className="mt-2 max-w-sm text-[14px] text-muted-foreground">{step.body}</p>
          {step.owner && (
            <p className="mt-4 inline-flex items-center gap-2 border border-crema/40 bg-crema/10 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-crema">Waits for your OK</p>
          )}
          <div className="mt-6 flex gap-2">
            <button type="button" onClick={() => setI((i + STEPS.length - 1) % STEPS.length)} className="h-8 border border-line-strong px-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Previous step">
              Prev
            </button>
            <button type="button" onClick={() => setI((i + 1) % STEPS.length)} className="h-8 border border-line-strong px-3 font-mono text-[11px] uppercase tracking-wider text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="Next step">
              Next
            </button>
          </div>
        </div>
        <div key={`u-${step.key}`} className="grid-lines relative animate-rise border border-line bg-card/60 p-4 sm:p-5">
          {step.ui}
        </div>
      </div>
    </div>
  );
}
