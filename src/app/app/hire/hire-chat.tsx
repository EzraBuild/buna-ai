"use client";

import { useEffect, useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CornerDownLeft, Loader2, PenLine } from "lucide-react";
import { cn } from "@/lib/utils";
import { BeanMark } from "@/components/brand";
import { STEPS, type StepKey } from "./steps";
import { Corners } from "@/components/base";
import { hireAgree, hireAnswer, hireApprovePlan, hireBack, hireChangePlan, hireChoose, hireRestart, hireStart, hireWritePlan, type HireResult } from "./actions";

export type { StepKey };
export type Entry = { role: "owner" | "buna"; text: string; step: string };
export type HireState =
  | { kind: "start" }
  | { kind: "answer"; step: "WHY" | "BASELINE" }
  | { kind: "measure"; target: number; window: string; deadline: string; budget: string }
  | { kind: "choose"; high: number; target: number }
  | { kind: "planning"; approvalId: string | null; planSummary: string | null; working: boolean }
  | { kind: "active" };


const SUGGESTIONS: Record<string, string[]> = {
  start: ["My afternoons are empty. I want more people in between 2 and 5.", "I launched a mango juice and I want people to try it.", "ከሰዓት በኋላ ካፌው ባዶ ነው። ከ8 እስከ 11 ሰዓት ብዙ ሰው እፈልጋለሁ።"],
  WHY: ["Rent went up and my staff are idle after lunch. Never discount injera firfir.", "I want to fill the slow hours before the fasting season ends."],
  BASELINE: ["About 20 customers on a normal afternoon", "Maybe 12 on a quiet weekday"],
  change: ["Let's aim for 90 instead.", "Make the budget 3,000 birr."],
};

const am = (t: string) => /[ሀ-፿]/.test(t);

/** Five steps across the top. Done steps are ticked; the current one is marked in crema. */
export function Stepper({ current }: { current: StepKey | "DONE" }) {
  const idx = current === "DONE" ? STEPS.length : STEPS.findIndex((s) => s.key === current);
  return (
    <nav aria-label="Hiring steps">
      <ol className={cn("grid gap-2 sm:grid-cols-5", idx < STEPS.length ? "grid-cols-6" : "grid-cols-5")}>
        {STEPS.map((s, i) => {
          const done = i < idx;
          const now = i === idx;
          return (
            <li key={s.key} aria-current={now ? "step" : undefined} className={cn("relative min-w-0 border px-3 py-2.5", now ? "border-crema/40 bg-crema/[0.06] max-sm:col-span-2" : "border-line bg-card")}>
              <div className="flex items-center gap-2">
                <span className={cn("grid size-5 shrink-0 place-items-center font-mono text-[11px] font-semibold", done ? "bg-foreground text-background" : now ? "bg-crema text-crema-foreground" : "bg-muted text-muted-foreground")}>{done ? <Check className="size-3" aria-hidden /> : i + 1}</span>
                <span className={cn("truncate text-[13px] font-medium", !done && !now && "text-muted-foreground", !now && "max-sm:sr-only")}>{s.label}</span>
              </div>
              <div className="mt-1 hidden truncate text-xs text-muted-foreground md:block">{s.hint}</div>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** "Edit" on a contract row: rewinds the chat to that step (or starts the brief again for the job). */
export function EditStep({ to, label }: { to: "JOB" | "WHY" | "MEASURE" | "BASELINE"; label: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (to === "JOB" && !window.confirm("Start the brief again with a new job? The answers so far are set aside.")) return;
        start(async () => {
          if (to === "JOB") await hireRestart();
          else await hireBack(to);
          router.refresh();
        });
      }}
      className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-crema disabled:opacity-50"
      aria-label={`Edit ${label}`}
    >
      {pending ? <Loader2 className="size-3 animate-spin" aria-hidden /> : <PenLine className="size-3" aria-hidden />} Edit
    </button>
  );
}

function Bubble({ e }: { e: Entry }) {
  const buna = e.role === "buna";
  return (
    <div className={cn("flex animate-rise gap-2.5", buna ? "justify-start" : "justify-end")}>
      {buna && <BeanMark className="mt-0.5 size-6 shrink-0 text-muted-foreground" title="Buna" />}
      <div lang={am(e.text) ? "am" : undefined} className={cn("max-w-[85%] whitespace-pre-wrap rounded-[18px] px-4 py-2.5 text-[14px] leading-relaxed", buna ? "rounded-tl-[6px] bg-muted text-foreground" : "rounded-tr-[6px] bg-foreground text-background")}>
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
  // The owner's message shows at once; the server's transcript replaces it when the reply lands
  // (the action revalidates the page in the same round trip, so nothing flickers or vanishes).
  const [shown, addShown] = useOptimistic(entries, (list, e: Entry) => [...list, e]);
  const router = useRouter();
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [shown.length, pending]);

  // While the plan is being written in the background, look again every 2 seconds.
  const writing = state.kind === "planning" && state.working;
  useEffect(() => {
    if (!writing) return;
    const t = setInterval(() => router.refresh(), 2000);
    return () => clearInterval(t);
  }, [writing, router]);

  const run = (fn: () => Promise<HireResult>, said?: string) =>
    start(async () => {
      if (said) {
        addShown({ role: "owner", text: said, step: "" });
        setText("");
      }
      const r = await fn();
      if (r.ok) {
        setError(null);
        setChanging(false);
      } else {
        setError(r.error);
        if (said) setText(said); // give the words back so nothing typed is lost
      }
    });

  const composer = (placeholder: string, send: (t: string) => Promise<HireResult>, suggestions: string[] = []) => (
    <div className="space-y-2">
      {suggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Examples">
          {suggestions.map((s) => (
            <button key={s} type="button" lang={am(s) ? "am" : undefined} onClick={() => setText(s)} className="max-w-full truncate border border-line bg-card px-3 py-1 text-left text-[12px] text-muted-foreground transition-colors hover:border-line-strong hover:text-foreground">
              {s}
            </button>
          ))}
        </div>
      )}
      <form
        className="flex items-end gap-2 rounded-2xl border border-input bg-card p-2 transition-colors focus-within:border-crema"
        onSubmit={(e) => {
          e.preventDefault();
          const said = text.trim();
          if (said) run(() => send(said), said);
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
              const said = text.trim();
              if (said) run(() => send(said), said);
            }
          }}
          placeholder={placeholder}
          disabled={!canEdit}
          className="min-h-[3rem] flex-1 resize-none bg-transparent px-1.5 py-1 text-[14px] outline-none placeholder:text-dim"
        />
        <button type="submit" disabled={!canEdit || pending || !text.trim()} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-primary px-3 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/85 disabled:opacity-40" aria-label="Send">
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CornerDownLeft className="size-4" aria-hidden />}
          <span className="max-sm:sr-only">Send</span>
        </button>
      </form>
    </div>
  );

  const btnPrimary = "inline-flex h-9 items-center gap-1.5 rounded-lg bg-crema px-4 text-sm font-medium text-crema-foreground transition-colors hover:bg-crema/90 disabled:opacity-50";
  const btnSecondary = "inline-flex h-9 items-center rounded-lg border border-line-strong bg-card px-4 text-sm transition-colors hover:bg-accent disabled:opacity-50";

  return (
    <section className="relative flex min-w-0 flex-col border border-line bg-card" aria-label="Conversation with Buna">
      <Corners />
      <div className="flex h-12 items-center justify-between border-b border-line px-5">
        <span className="text-[15px] font-semibold tracking-tight">Conversation</span>
        <span className="text-[13px] text-muted-foreground">{pending ? "Buna is typing…" : "Buna · your manager"}</span>
      </div>

      <div className="max-h-[62vh] min-h-[320px] flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {shown.length === 0 && state.kind === "start" && (
          <Bubble e={{ role: "buna", step: "JOB", text: `Hi ${ownerFirstName}, I'm Buna, your new marketing employee. Tell me what you want, in your own words. I'll ask why it matters, we'll agree how to measure it, and I'll check where you are today before I write a plan.` }} />
        )}
        {shown.map((e, i) => (
          <Bubble key={i} e={e} />
        ))}
        {pending && (
          <div className="flex items-center gap-2.5">
            <BeanMark className="size-6 text-muted-foreground" title="" />
            <span className="inline-flex items-center gap-1 rounded-[18px] rounded-tl-[6px] bg-muted px-4 py-3" aria-label="Buna is typing">
              <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.3s]" />
              <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground [animation-delay:-0.15s]" />
              <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground" />
            </span>
          </div>
        )}
        <div ref={end} />
      </div>

      <div className="space-y-3 border-t border-line p-4">
        {error && (
          <p role="alert" className="rounded-xl border border-l-[3px] border-line border-l-bad bg-bad/[0.07] px-3 py-2 text-[13px]">
            {error}
          </p>
        )}
        {!canEdit && <p className="text-[13px] text-muted-foreground">You&apos;re viewing this café read-only.</p>}

        {canEdit && state.kind === "start" && composer("What do you want Buna to achieve?", hireStart, SUGGESTIONS.start)}
        {canEdit && state.kind === "answer" && composer(state.step === "WHY" ? "Why does it matter, and what's off limits?" : "Roughly how many customers today?", hireAnswer, SUGGESTIONS[state.step])}

        {canEdit && state.kind === "measure" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="label-mono">Proposed measure</span>
              <span className="font-mono text-[10px] uppercase tracking-wider text-crema">your OK</span>
            </div>
            <dl className="grid grid-cols-2 gap-px border border-line bg-line sm:grid-cols-4">
              {[
                ["Target", `${state.target} extra`],
                ["Counted", state.window],
                ["By", state.deadline],
                ["Budget", state.budget],
              ].map(([k, v]) => (
                <div key={k} className="bg-background p-3">
                  <dt className="label-mono">{k}</dt>
                  <dd className="mt-1 text-[15px]">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="text-[12px] text-muted-foreground">Counted by codes redeemed at your counter, so every customer is real.</p>
            {!changing ? (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={pending} onClick={() => run(hireAgree)} className={btnPrimary}>
                  <Check className="size-4" aria-hidden /> Agree
                </button>
                <button type="button" onClick={() => setChanging(true)} className={btnSecondary}>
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
            <button type="button" disabled={pending} onClick={() => run(() => hireChoose("range"))} className={btnPrimary}>
              Aim for {state.high}
            </button>
            <button type="button" disabled={pending} onClick={() => run(() => hireChoose("keep"))} className={btnSecondary}>
              Keep {state.target} anyway
            </button>
          </div>
        )}

        {state.kind === "planning" && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="label-mono">Step 5 · The plan</span>
              {state.approvalId && <span className="font-mono text-[10px] uppercase tracking-wider text-crema">waiting for your OK</span>}
            </div>
            {state.working && !state.planSummary ? (
              <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Writing the plan and checking it against your menu, budget and the calendar…
              </p>
            ) : state.planSummary ? (
              <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap border border-line bg-background p-3 font-mono text-[12px] leading-relaxed text-muted-foreground">{state.planSummary}</pre>
            ) : (
              <p className="text-[13px] text-muted-foreground">The Manager is writing the plan and checking it against your menu, budget and the calendar.</p>
            )}
            {canEdit && state.approvalId && !changing && (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={pending} onClick={() => run(() => hireApprovePlan(state.approvalId!))} className={btnPrimary}>
                  <Check className="size-4" aria-hidden /> Approve the plan
                </button>
                <button type="button" onClick={() => setChanging(true)} className={btnSecondary}>
                  Ask for changes
                </button>
              </div>
            )}
            {canEdit && state.approvalId && changing && composer("What should the plan do differently?", (t) => hireChangePlan(state.approvalId!, t), ["Post more on Telegram and less on Instagram.", "No offers on Fridays."])}
            {canEdit && !state.approvalId && !state.working && (
              <button type="button" disabled={pending} onClick={() => run(hireWritePlan)} className={btnSecondary}>
                {pending ? "Writing the plan…" : "Write the plan now"}
              </button>
            )}
            <p className="text-[12px] text-dim">You approve the plan once. Each new discount still asks for your OK separately.</p>
          </div>
        )}

        {state.kind === "active" && <p className="text-[13px] text-muted-foreground">The brief is signed. Buna reports every evening in Telegram.</p>}
      </div>
    </section>
  );
}
