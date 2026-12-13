"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Megaphone, Send } from "lucide-react";
import { Corners } from "@/components/base";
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

const timeFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Addis_Ababa" });
const hhmm = (iso: string) => timeFmt.format(new Date(iso));

/**
 * The sandbox: the four Telegram chats side by side (owner, staff, customer, the café's channel).
 * Same router, jobs and policy gate as real Telegram; only the transport is recorded.
 */
export function SandboxChats({ chats, customerId, canEdit = true }: { chats: SandboxChat[]; customerId?: number; canEdit?: boolean }) {
  return (
    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
      {chats.map((c) => (
        <ChatPanel key={c.key} chat={c} customerId={customerId} canEdit={canEdit} />
      ))}
    </div>
  );
}

function ChatPanel({ chat, customerId, canEdit }: { chat: SandboxChat; customerId?: number; canEdit: boolean }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  // Stay on the newest message, also when images load and push the list down, unless the
  // reader has scrolled up to look at something older.
  const pinned = useRef(true);
  const toBottom = () => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  };

  useEffect(() => {
    pinned.current = true;
    toBottom();
  }, [chat.messages.length]);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      setError(r.ok ? null : (r.error ?? "Something went wrong."));
      router.refresh();
    });

  return (
    <section className="relative flex h-[560px] min-w-0 flex-col border border-line bg-card xl:h-[calc(100dvh-12.5rem)] xl:min-h-[480px]" aria-label={`${chat.name}, as ${chat.as}`}>
      <Corners />
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-line px-4">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-[13px] font-semibold text-background" aria-hidden>
          {chat.channel ? <Megaphone className="size-3.5" /> : chat.name.trim().charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] font-semibold">{chat.name}</div>
          <div className="truncate text-[12px] text-muted-foreground">{chat.subtitle}</div>
        </div>
        <span className="shrink-0 border border-line-strong px-1.5 text-[11px] leading-5 text-muted-foreground">{chat.as}</span>
      </header>

      <div
        ref={box}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-background px-3 py-3"
        aria-live="polite"
      >
        {chat.messages.length === 0 && <p className="mt-12 text-center text-[13px] text-muted-foreground">{chat.channel ? "No posts yet" : "No messages yet"}</p>}
        {chat.messages.map((m) => {
          const fromBot = m.direction === "out";
          return (
            <div key={m.id} className={cn("flex animate-fade flex-col", fromBot ? "items-start" : "items-end")}>
              <div className={cn("max-w-[90%] rounded-[16px] px-3 pb-1.5 pt-2 text-[13px] leading-snug", fromBot ? "rounded-bl-[4px] border border-line bg-card text-foreground" : "rounded-br-[4px] bg-foreground text-background")}>
                {(m.photoUrl || m.photoData) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.photoUrl ?? `data:image/png;base64,${m.photoData}`} alt="Image sent by the bot" className="mb-1.5 w-full rounded-[10px]" onLoad={toBottom} />
                )}
                <span className="whitespace-pre-wrap break-words" lang={/[ሀ-፿]/.test(m.text) ? "am" : undefined}>
                  {m.text}
                </span>
                <span className={cn("float-right ml-2 mt-1 translate-y-0.5 text-[10px] tabular-nums", fromBot ? "text-muted-foreground" : "text-background/60")}>{hhmm(m.at)}</span>
              </div>
              {fromBot && m.keyboard?.inline_keyboard?.length ? (
                <div className="mt-1 w-full max-w-[90%] space-y-1">
                  {m.keyboard.inline_keyboard.map((row, i) => (
                    <div key={i} className="flex gap-1">
                      {row.map((b) => {
                        const param = b.url ? startParam(b.url) : null;
                        return (
                          <button
                            key={b.text}
                            type="button"
                            disabled={pending || (!canEdit && !(b.url && !param)) || (!b.callback_data && !param && !b.url)}
                            className="min-w-0 flex-1 truncate rounded-[8px] border border-line bg-card px-2 py-1.5 text-[12px] font-medium transition-colors hover:border-foreground/40 hover:bg-accent disabled:opacity-50"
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
      </div>

      {error && <p className="shrink-0 border-t border-line bg-bad/[0.07] px-3 py-1.5 text-[12px] text-bad">{error}</p>}
      {chat.persona && !canEdit ? (
        <div className="grid h-14 shrink-0 place-items-center border-t border-line px-3 text-center text-[12px] text-muted-foreground">Read-only: only the café&apos;s owner can send here</div>
      ) : chat.persona ? (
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
          <label className="sr-only" htmlFor={`tg-${chat.key}`}>
            Message as {chat.as}
          </label>
          <input id={`tg-${chat.key}`} value={text} onChange={(e) => setText(e.target.value)} placeholder={chat.placeholder ?? "Write a message…"} className="h-9 min-w-0 flex-1 bg-transparent px-1 text-[13px] outline-none placeholder:text-muted-foreground" autoComplete="off" />
          <button type="submit" disabled={pending || !text.trim()} className="grid size-9 shrink-0 place-items-center bg-foreground text-background transition-opacity disabled:opacity-30" aria-label="Send">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
          </button>
        </form>
      ) : (
        <div className="grid h-14 shrink-0 place-items-center border-t border-line px-3 text-center text-[12px] text-muted-foreground">Customers tap “Get my code” under an offer post</div>
      )}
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
