"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { cn } from "@/lib/utils";
import { sandboxSend, sandboxTap, type Persona } from "./actions";

export type SandboxMsg = {
  id: string;
  direction: string;
  messageId: number;
  text: string;
  keyboard: { inline_keyboard?: ({ text: string; callback_data?: string; url?: string })[][] } | null;
  photoUrl: string | null;
  photoData: string | null;
  at: string;
};

const startParam = (url: string) => /t\.me\/[^?]+\?start=([A-Za-z0-9_-]+)/.exec(url)?.[1] ?? null;

export function Phone({ title, subtitle, persona, messages, customerId, channel = false, placeholder }: { title: string; subtitle: string; persona?: Persona; messages: SandboxMsg[]; customerId?: number; channel?: boolean; placeholder?: string }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      setError(r.ok ? null : (r.error ?? "Something went wrong."));
      router.refresh();
    });

  return (
    <section className="flex h-[640px] flex-col overflow-hidden rounded-[1.75rem] border-[5px] border-[#1c1c1c] bg-[#0e1621] text-[#f5f5f5] ring-1 ring-line" aria-label={title}>
      <header className="flex items-center gap-2 bg-[#17212b] px-4 py-3 text-white">
        <div className="grid size-8 place-items-center rounded-full bg-[#2a1a12] text-xs font-semibold text-[#f1e6d6]" aria-hidden>
          {channel ? "#" : "B"}
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{title}</div>
          <div className="truncate text-[11px] text-[#7f91a4]">{subtitle}</div>
        </div>
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite">
        {messages.length === 0 && <p className="mt-10 text-center font-mono text-[11px] text-[#7f91a4]">No messages yet.</p>}
        {messages.map((m) => {
          const out = m.direction === "out";
          return (
            <div key={m.id} className={cn("flex animate-fade", out ? "justify-start" : "justify-end")}>
              <div className={cn("max-w-[88%] rounded-xl px-3 py-2 text-[13px] leading-snug", out ? "rounded-tl-sm bg-[#182533] text-[#f5f5f5]" : "rounded-tr-sm bg-[#2b5278] text-white")}>
                {(m.photoUrl || m.photoData) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.photoUrl ?? `data:image/png;base64,${m.photoData}`} alt="Image sent by the bot" className="mb-2 w-full rounded-lg" loading="lazy" />
                )}
                <p className="whitespace-pre-wrap break-words" lang={/[ሀ-፿]/.test(m.text) ? "am" : undefined}>
                  {m.text}
                </p>
                {out && m.keyboard?.inline_keyboard?.length ? (
                  <div className="mt-2 space-y-1">
                    {m.keyboard.inline_keyboard.map((row, i) => (
                      <div key={i} className="flex gap-1">
                        {row.map((b) => {
                          const param = b.url ? startParam(b.url) : null;
                          return (
                            <button
                              key={b.text}
                              type="button"
                              disabled={pending || (!b.callback_data && !param && !b.url)}
                              className="flex-1 rounded-md bg-[#2b5278]/60 px-2 py-1.5 text-[12px] font-medium text-white transition hover:bg-[#2b5278] focus-visible:outline-2 disabled:opacity-50"
                              onClick={() => {
                                if (b.callback_data && persona) run(() => sandboxTap(persona, b.callback_data!, m.messageId, customerId));
                                else if (param) run(() => sandboxSend("customer", `/start ${param}`, customerId));
                                else if (b.url) window.open(b.url, "_blank", "noopener");
                              }}
                            >
                              {b.text}
                              {param && channel ? " ↗" : ""}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {persona ? (
        <form
          className="flex items-center gap-2 border-t border-white/5 bg-[#17212b] p-2"
          onSubmit={(e) => {
            e.preventDefault();
            const body = text;
            setText("");
            run(() => sandboxSend(persona, body, customerId));
          }}
        >
          <label className="sr-only" htmlFor={`msg-${persona}`}>
            Message as {title}
          </label>
          <input id={`msg-${persona}`} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder ?? "Message"} className="min-w-0 flex-1 rounded-full bg-[#242f3d] px-3 py-2 text-sm text-white placeholder:text-[#7f91a4] focus-visible:outline-2" />
          <button type="submit" disabled={pending || !text.trim()} className="grid size-9 place-items-center rounded-full bg-[#2b5278] text-white disabled:opacity-40" aria-label="Send">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          </button>
        </form>
      ) : (
        <div className="border-t border-white/5 bg-[#17212b] p-2 text-center font-mono text-[10px] text-[#7f91a4]">Customers tap “Get my code” under an offer post.</div>
      )}
      {error && <p className="bg-[#3a1a1f] px-3 py-1 text-[11px] text-[#ff8a8a]">{error}</p>}
    </section>
  );
}

export function AutoRefresh({ every = 4000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, every);
    return () => clearInterval(t);
  }, [router, every]);
  return null;
}
