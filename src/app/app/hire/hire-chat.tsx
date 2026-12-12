"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Loader2, PenLine, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { BeanMark } from "@/components/brand";
import { hireAgree, hireAnswer, hireApprovePlan, hireBack, hireChangePlan, hireChoose, hireStart, hireWritePlan, type HireResult } from "./actions";

export type Entry = { role: "owner" | "buna"; text: string; step: string };
export type StepKey = "JOB" | "WHY" | "MEASURE" | "BASELINE" | "PLAN";
export type HireState =
  | { kind: "start" }
  | { kind: "answer"; step: "WHY" | "BASELINE" }
  | { kind: "measure"; target: number; window: string; deadline: string; budget: string }
  | { kind: "choose"; high: number; target: number }
  | { kind: "planning"; approvalId: string | null; planSummary: string | null }
  | { kind: "active" };

const STEPS: { key: StepKey; label: string; hint: string }[] = [
  { key: "JOB", label: "The job", hint: "What you want, in your words" },
  { key: "WHY", label: "The why", hint: "Why it matters, what's off limits" },
  { key: "MEASURE", label: "The measure", hint: "Target, deadline, budget" },
  { key: "BASELINE", label: "The baseline", hint: "Where you are today" },
  { key: "PLAN", label: "The plan", hint: "Buna's plan, your approval" },
];

const SUGGESTIONS: Record<string, string[]> = {
  start: ["My afternoons are empty. I want more people in between 2 and 5.", "I launched a mango juice and I want people to try it.", "ከሰዓት በኋላ ካፌው ባዶ ነው። ከ8 እስከ 11 ሰዓት ብዙ ሰው እፈልጋለሁ።"],
  WHY: ["Rent went up and my staff are idle after lunch. Never discount injera firfir.", "I want to fill the slow hours before the fasting season ends."],
  BASELINE: ["About 20 customers on a normal afternoon", "Maybe 12 on a quiet weekday"],
  change: ["Let's aim for 90 instead.", "Make the budget 3,000 birr."],
};

export function Stepper({ current, canEdit, editable }: { current: StepKey | "DONE"; canEdit: boolean; editable: boolean }) {
  const idx = current === "DONE" ? STEPS.length : STEPS.findIndex((s) => s.key === current);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <nav aria-label="Hiring steps">
      <div className="sm:hidden">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold">{idx >= STEPS.length ? "Brief agreed" : `Step ${idx + 1} of ${STEPS.length}: ${STEPS[idx].label}`}</span>
          <span className="text-muted-foreground">{idx < STEPS.length ? STEPS[idx].hint : ""}</span>
        </div>
        <div className="mt-2 flex gap-1" aria-hidden>
          {STEPS.map((s, i) => (
            <span key={s.key} className={cn("h-1.5 flex-1 rounded-full", i < idx ? "bg-good" : i === idx ? "bg-roast" : "bg-muted")} />
          ))}
        </div>
        {editable && canEdit && STEPS.some((s, i) => i < idx && (s.key === "WHY" || s.key === "MEASURE" || s.key === "BASELINE")) && (
          <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
            <span className="text-muted-foreground">Go back to:</span>
            {STEPS.map((s, i) =>
              i < idx && (s.key === "WHY" || s.key === "MEASURE" || s.key === "BASELINE") ? (
                <button
                  key={s.key}
                  type="button"
                  disabled={pending}
                  className="font-medium text-cherry underline-offset-2 hover:underline"
                  onClick={() => start(async () => {
                    await hireBack(s.key as "WHY" | "MEASURE" | "BASELINE");
                    router.refresh();
                  })}
                >
                  {s.label}
                </button>
              ) : null,
            )}
          </div>
        )}
      </div>
      <ol className="hidden gap-1.5 sm:grid" style={{ gridTemplateColumns: `repeat(${STEPS.length}, minmax(0, 1fr))` }}>
        {STEPS.map((s, i) => {
          const done = i < idx;
          const now = i === idx;
          const back = done && editable && canEdit && (s.key === "WHY" || s.key === "MEASURE" || s.key === "BASELINE");
          return (
            <li key={s.key} className={cn("min-w-0 rounded-xl border px-2.5 py-2 transition", now ? "border-roast bg-card shadow-sm" : done ? "border-border bg-secondary/60" : "border-dashed border-border bg-transparent")} aria-current={now ? "step" : undefined}>
              <div className="flex items-center gap-1.5">
                <span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold", done ? "bg-good text-white" : now ? "bg-roast text-cream" : "bg-muted text-muted-foreground")}>{done ? <Check className="size-3" aria-hidden /> : i + 1}</span>
                <span className={cn("truncate text-[13px] font-semibold", !done && !now && "text-muted-foreground")}>{s.label}</span>
              </div>
              <div className="mt-1 line-clamp-2 text-[11px] leading-tight text-muted-foreground">{s.hint}</div>
              {back && (
                <button
                  type="button"
                  disabled={pending}
                  className="mt-1 inline-flex items-center gap-0.5 rounded text-[11px] font-medium text-cherry underline-offset-2 hover:underline"
                  onClick={() => start(async () => {
                    await hireBack(s.key as "WHY" | "MEASURE" | "BASELINE");
                    router.refresh();
                  })}
                >
                  <PenLine className="size-3" aria-hidden /> Change
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function Bubble({ e }: { e: Entry }) {
  const buna = e.role === "buna";
  const am = /[ሀ-፿]/.test(e.text);
  return (
    <div className={cn("flex animate-rise gap-2", buna ? "justify-start" : "justify-end")}>
      {buna && <BeanMark className="mt-1 size-7 shrink-0" title="Buna" />}
      <div lang={am ? "am" : undefined} className={cn("max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed shadow-sm", buna ? "rounded-tl-sm border border-border bg-card" : "rounded-tr-sm bg-roast text-cream")}>
        {e.text}
      </div>
    </div>
  );
}

export function HireChat({ entries, state, canEdit, ownerFirstName }: { entries: Entry[]; state: HireState; canEdit: boolean; ownerFirstName: string }) {
  const [text, setText] = useState("");
  const [changing, setChanging] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [entries.length, pending]);

  const run = (fn: () => Promise<HireResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setError(null);
        setText("");
        setChanging(false);
        after?.();
      } else setError(r.error);
      router.refresh();
    });

  const composer = (placeholder: string, send: (t: string) => Promise<HireResult>, suggestions: string[] = []) => (
    <div className="space-y-2">
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Examples">
          {suggestions.map((s) => (
            <button key={s} type="button" lang={/[ሀ-፿]/.test(s) ? "am" : undefined} onClick={() => setText(s)} className="rounded-full border border-border bg-card px-3 py-1 text-xs text-mocha transition hover:border-roast hover:text-roast">
              {s.length > 64 ? `${s.slice(0, 62)}…` : s}
            </button>
          ))}
        </div>
      )}
      <form
        className="flex items-end gap-2 rounded-2xl border border-input bg-card p-2 focus-within:ring-2 focus-within:ring-ring/40"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) run(() => send(text));
        }}
      >
        <label htmlFor="hire-input" className="sr-only">
          {placeholder}
        </label>
        <textarea
          id="hire-input"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (text.trim()) run(() => send(text));
            }
          }}
          placeholder={placeholder}
          disabled={!canEdit || pending}
          className="min-h-[3rem] flex-1 resize-none bg-transparent px-2 py-1.5 text-[15px] outline-none placeholder:text-muted-foreground"
        />
        <button type="submit" disabled={!canEdit || pending || !text.trim()} className="grid size-10 shrink-0 place-items-center rounded-xl bg-roast text-cream transition hover:bg-espresso disabled:opacity-40" aria-label="Send">
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        </button>
      </form>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="space-y-3" aria-live="polite">
        {entries.length === 0 && state.kind === "start" && (
          <Bubble e={{ role: "buna", step: "JOB", text: `Hi ${ownerFirstName}, I'm Buna, your new marketing employee. Tell me what you want, in your own words. I'll ask why it matters, we'll agree how to measure it, and I'll check where you are today before I write a plan.` }} />
        )}
        {entries.map((e, i) => (
          <Bubble key={i} e={e} />
        ))}
        {pending && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <BeanMark className="size-6" title="" />
            <span className="inline-flex items-center gap-1">
              Buna is thinking <Loader2 className="size-3.5 animate-spin" aria-hidden />
            </span>
          </div>
        )}
        <div ref={end} />
      </div>

      {error && (
        <p role="alert" className="rounded-xl border border-bad/30 bg-[#fbeef0] px-3 py-2 text-sm text-[#6d1426]">
          {error}
        </p>
      )}

      {!canEdit && <p className="text-sm text-muted-foreground">You&apos;re viewing this café read-only.</p>}

      {canEdit && state.kind === "start" && composer("What do you want Buna to achieve?", hireStart, SUGGESTIONS.start)}
      {canEdit && state.kind === "answer" && composer(state.step === "WHY" ? "Why does it matter, and what's off limits?" : "Roughly how many customers today?", hireAnswer, SUGGESTIONS[state.step])}

      {canEdit && state.kind === "measure" && (
        <div className="space-y-3 rounded-2xl border border-roast/30 bg-card p-4 shadow-sm">
          <div className="text-xs font-semibold uppercase tracking-wide text-mocha">Proposed measure</div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Target", `${state.target} extra customers`],
              ["Counted", state.window],
              ["By", state.deadline],
              ["Discount budget", state.budget],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="font-heading text-lg leading-snug">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-muted-foreground">Counted by codes redeemed at your counter, so every customer is real.</p>
          {!changing ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending} onClick={() => run(hireAgree)} className="inline-flex items-center gap-1.5 rounded-xl bg-cherry px-4 py-2 text-sm font-semibold text-white transition hover:bg-cherry-dark disabled:opacity-50">
                <Check className="size-4" aria-hidden /> Agree
              </button>
              <button type="button" onClick={() => setChanging(true)} className="rounded-xl border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-secondary">
                Change it
              </button>
            </div>
          ) : (
            composer("What should change? The number, the deadline or the budget.", hireAnswer, SUGGESTIONS.change)
          )}
        </div>
      )}

      {canEdit && state.kind === "choose" && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pending} onClick={() => run(() => hireChoose("range"))} className="rounded-xl bg-cherry px-4 py-2 text-sm font-semibold text-white hover:bg-cherry-dark disabled:opacity-50">
            Aim for {state.high}
          </button>
          <button type="button" disabled={pending} onClick={() => run(() => hireChoose("keep"))} className="rounded-xl border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-secondary disabled:opacity-50">
            Keep {state.target} anyway
          </button>
        </div>
      )}

      {state.kind === "planning" && (
        <div className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold uppercase tracking-wide text-mocha">Step 5 · The plan</div>
            {state.approvalId && <span className="rounded-full bg-[#fdf3e3] px-2 py-0.5 text-xs font-medium text-warn">Waiting for your OK</span>}
          </div>
          {state.planSummary ? (
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed">{state.planSummary}</pre>
          ) : (
            <p className="text-sm text-muted-foreground">The Manager is writing the plan and checking it against your menu, budget and the calendar.</p>
          )}
          {canEdit && state.approvalId && !changing && (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending} onClick={() => run(() => hireApprovePlan(state.approvalId!))} className="inline-flex items-center gap-1.5 rounded-xl bg-cherry px-4 py-2 text-sm font-semibold text-white hover:bg-cherry-dark disabled:opacity-50">
                <Check className="size-4" aria-hidden /> Approve the plan
              </button>
              <button type="button" onClick={() => setChanging(true)} className="rounded-xl border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-secondary">
                Ask for changes
              </button>
            </div>
          )}
          {canEdit && state.approvalId && changing && composer("What should the plan do differently?", (t) => hireChangePlan(state.approvalId!, t), ["Post more on Telegram and less on Instagram.", "No offers on Fridays."])}
          {canEdit && !state.approvalId && (
            <button type="button" disabled={pending} onClick={() => run(hireWritePlan)} className="rounded-xl bg-roast px-4 py-2 text-sm font-semibold text-cream hover:bg-espresso disabled:opacity-50">
              {pending ? "Writing the plan…" : "Write the plan now"}
            </button>
          )}
          <p className="text-xs text-muted-foreground">You approve the plan once. Each new discount still asks for your OK separately.</p>
        </div>
      )}

      {canEdit && (state.kind === "answer" || state.kind === "measure" || state.kind === "choose") && entries.length > 0 && (
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          <ArrowLeft className="size-3" aria-hidden /> You can go back to any earlier step with “Change”.
        </p>
      )}
    </div>
  );
}
