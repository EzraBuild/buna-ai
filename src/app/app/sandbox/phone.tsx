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

export type SandboxChat = {
  key: string;
  name: string;
  /** Who you are in this chat, e.g. "Owner". */
  as: string;
  subtitle: string;
  persona?: Persona;
  channel?: boolean;
  placeholder?: string;
  messages: SandboxMsg[];
};

const AVATAR = ["#e17076", "#7bc862", "#65aadd", "#a695e7", "#faa774", "#6ec9cb", "#ee7aae"];
const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Addis_Ababa" });
const hhmm = (iso: string) => timeFmt.format(new Date(iso));

function Avatar({ name, i, size = "size-11" }: { name: string; i: number; size?: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center rounded-full text-[15px] font-semibold text-white", size)} style={{ background: AVATAR[i % AVATAR.length] }} aria-hidden>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

/**
 * The sandbox as one Telegram window: chats on the left, the open chat on the right. Same router,
 * jobs and policy gate as real Telegram; only the transport is recorded instead of sent.
 */
export function TelegramWindow({ chats, customerId }: { chats: SandboxChat[]; customerId?: number }) {
  const [openKey, setOpenKey] = useState(chats[0]?.key);
  const chat = chats.find((c) => c.key === openKey) ?? chats[0];
  const idx = chats.indexOf(chat);
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [chat?.key, chat?.messages.length]);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      setError(r.ok ? null : (r.error ?? "Something went wrong."));
      router.refresh();
    });

  if (!chat) return null;
  return (
    <div className="grid h-[calc(100dvh-12.5rem)] min-h-[520px] grid-cols-[minmax(0,1fr)] border border-line bg-card md:grid-cols-[17rem_minmax(0,1fr)] lg:grid-cols-[20rem_minmax(0,1fr)]">
      {/* Chat list */}
      <aside className="flex min-h-0 flex-col border-r border-line max-md:hidden" aria-label="Chats">
        <div className="border-b border-line p-3">
          <div className="flex h-9 items-center rounded-full bg-muted px-4 text-[13px] text-muted-foreground">Search</div>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {chats.map((c, i) => {
            const last = c.messages[c.messages.length - 1];
            const active = c.key === chat.key;
            return (
              <li key={c.key}>
                <button type="button" onClick={() => setOpenKey(c.key)} aria-current={active ? "true" : undefined} className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors", active ? "bg-[#3390ec] text-white dark:bg-[#2b5278]" : "hover:bg-accent")}>
                  <Avatar name={c.name} i={i} size="size-12" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[14px] font-semibold">{c.name}</span>
                      <span className={cn("shrink-0 text-[12px]", active ? "text-white/80" : "text-muted-foreground")}>{last ? hhmm(last.at) : ""}</span>
                    </span>
                    <span className={cn("flex items-center gap-1.5 text-[13px]", active ? "text-white/85" : "text-muted-foreground")}>
                      <span className={cn("shrink-0 border px-1 text-[10px] leading-4", active ? "border-white/40" : "border-line-strong")}>{c.as}</span>
                      <span className="truncate" lang={last && /[ሀ-፿]/.test(last.text) ? "am" : undefined}>{last ? last.text.split("\n")[0] : c.channel ? "No posts yet" : "No messages yet"}</span>
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {/* Open chat */}
      <section className="flex min-h-0 min-w-0 flex-col" aria-label={chat.name}>
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
          <select value={chat.key} onChange={(e) => setOpenKey(e.target.value)} className="h-9 border border-line bg-card px-2 text-[13px] md:hidden" aria-label="Open chat">
            {chats.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name} · {c.as}
              </option>
            ))}
          </select>
          <Avatar name={chat.name} i={idx} size="size-9" />
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold">{chat.name}</div>
            <div className="truncate text-[12px] text-muted-foreground">{chat.subtitle}</div>
          </div>
        </header>

        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto bg-[linear-gradient(160deg,#dbe8c0_0%,#b5d4a0_50%,#8fc19a_100%)] px-4 py-4 dark:bg-none dark:bg-[#0e1621] sm:px-10" aria-live="polite">
          {chat.messages.length === 0 && (
            <p className="mx-auto mt-16 w-fit rounded-full bg-black/25 px-3 py-1 text-[13px] text-white">{chat.channel ? "No posts yet" : "No messages here yet"}</p>
          )}
          {chat.messages.map((m) => {
            const fromBot = m.direction === "out";
            return (
              <div key={m.id} className={cn("flex animate-fade flex-col", fromBot ? "items-start" : "items-end")}>
                <div className={cn("relative max-w-[min(32rem,85%)] rounded-[14px] px-3 pb-1.5 pt-2 text-[14px] leading-snug shadow-[0_1px_1px_rgb(0_0_0/0.12)]", fromBot ? "rounded-bl-[4px] bg-white text-[#000] dark:bg-[#182533] dark:text-[#f5f5f5]" : "rounded-br-[4px] bg-[#effdde] text-[#000] dark:bg-[#2b5278] dark:text-white")}>
                  {(m.photoUrl || m.photoData) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.photoUrl ?? `data:image/png;base64,${m.photoData}`} alt="Image sent by the bot" className="-mx-1 mb-1.5 w-[calc(100%+0.5rem)] max-w-none rounded-[10px]" loading="lazy" />
                  )}
                  <span className="whitespace-pre-wrap break-words" lang={/[ሀ-፿]/.test(m.text) ? "am" : undefined}>
                    {m.text}
                  </span>
                  <span className={cn("float-right ml-3 mt-1.5 translate-y-0.5 text-[11px]", fromBot ? "text-[#a0acb6] dark:text-[#6d7f8f]" : "text-[#5dae58] dark:text-[#7da8d3]")}>
                    {hhmm(m.at)}
                    {!fromBot && " ✓✓"}
                  </span>
                </div>
                {fromBot && m.keyboard?.inline_keyboard?.length ? (
                  <div className="mt-1 w-full max-w-[min(32rem,85%)] space-y-1">
                    {m.keyboard.inline_keyboard.map((row, i) => (
                      <div key={i} className="flex gap-1">
                        {row.map((b) => {
                          const param = b.url ? startParam(b.url) : null;
                          return (
                            <button
                              key={b.text}
                              type="button"
                              disabled={pending || (!b.callback_data && !param && !b.url)}
                              className="flex-1 rounded-[8px] bg-black/25 px-2 py-2 text-[13px] font-medium text-white backdrop-blur-sm transition hover:bg-black/35 disabled:opacity-50 dark:bg-[#182533] dark:hover:bg-[#22303f]"
                              onClick={() => {
                                if (b.callback_data && chat.persona) run(() => sandboxTap(chat.persona!, b.callback_data!, m.messageId, customerId));
                                else if (param) run(() => sandboxSend("customer", `/start ${param}`, customerId));
                                else if (b.url) window.open(b.url, "_blank", "noopener");
                              }}
                            >
                              {b.text}
                              {(param || b.url) && " ↗"}
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
          <div ref={end} />
        </div>

        {error && <p className="shrink-0 bg-bad/10 px-4 py-1.5 text-[12px] text-bad">{error}</p>}
        {chat.persona ? (
          <form
            className="flex h-14 shrink-0 items-center gap-2 border-t border-line px-3"
            onSubmit={(e) => {
              e.preventDefault();
              const body = text.trim();
              if (!body) return;
              setText("");
              run(() => sandboxSend(chat.persona!, body, customerId));
            }}
          >
            <label className="sr-only" htmlFor="tg-input">
              Message as {chat.as}
            </label>
            <input id="tg-input" value={text} onChange={(e) => setText(e.target.value)} placeholder={chat.placeholder ?? "Write a message…"} className="h-10 min-w-0 flex-1 bg-transparent px-2 text-[14px] outline-none placeholder:text-muted-foreground" autoComplete="off" />
            <button type="submit" disabled={pending || !text.trim()} className="grid size-10 place-items-center text-[#3390ec] transition-opacity disabled:opacity-40" aria-label="Send">
              {pending ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5" />}
            </button>
          </form>
        ) : (
          <div className="grid h-14 shrink-0 place-items-center border-t border-line text-[13px] text-muted-foreground">Customers tap “Get my code” under an offer post</div>
        )}
      </section>
    </div>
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
