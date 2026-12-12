"use client";

import { useActionState, useState, useTransition } from "react";
import { buttonClass, inputClass } from "@/components/base";
import type { Result } from "@/app/app/actions";
import { editPost, replyToCustomer, saveDailyStat } from "@/app/app/actions";

export function RunButton({ run, label, className, disabled, confirm }: { run: () => Promise<Result>; label: string; className?: string; disabled?: boolean; confirm?: string }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<Result | null>(null);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button
        type="button"
        className={className ?? buttonClass.small}
        disabled={pending || disabled}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          start(async () => setRes(await run()));
        }}
      >
        {pending ? "…" : label}
      </button>
      {res && !res.ok && <span className="text-xs text-red-700">{res.error}</span>}
      {res?.ok && res.message && <span className="text-xs text-emerald-700">{res.message}</span>}
    </span>
  );
}

export function EditPostForm({ groupId, initial, disabled }: { groupId: string; initial: string; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(initial);
  const [pending, start] = useTransition();
  const [res, setRes] = useState<Result | null>(null);
  if (!open) {
    return (
      <button type="button" className={buttonClass.small} disabled={disabled} onClick={() => setOpen(true)}>
        Edit
      </button>
    );
  }
  return (
    <div className="mt-2 w-full space-y-2">
      <textarea className={inputClass} rows={5} value={text} onChange={(e) => setText(e.target.value)} />
      <p className="text-xs text-muted-foreground">Prices and the offer are checked against the menu. The claim link and hashtags are kept.</p>
      <div className="flex items-center gap-2">
        <button className={buttonClass.primary} disabled={pending} onClick={() => start(async () => setRes(await editPost(groupId, text)))}>
          {pending ? "Checking…" : "Save edit"}
        </button>
        <button className={buttonClass.secondary} onClick={() => setOpen(false)}>
          Cancel
        </button>
        {res && <span className={`text-xs ${res.ok ? "text-emerald-700" : "text-red-700"}`}>{res.ok ? res.message : res.error}</span>}
      </div>
    </div>
  );
}

export function ReplyForm({ conversationId, disabled }: { conversationId: string; disabled: boolean }) {
  const [text, setText] = useState("");
  const [pending, start] = useTransition();
  const [res, setRes] = useState<Result | null>(null);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input className={`${inputClass} flex-1`} placeholder="Reply as the café…" value={text} onChange={(e) => setText(e.target.value)} disabled={disabled} />
      <button
        className={buttonClass.primary}
        disabled={disabled || pending || !text.trim()}
        onClick={() =>
          start(async () => {
            const r = await replyToCustomer(conversationId, text);
            setRes(r);
            if (r.ok) setText("");
          })
        }
      >
        {pending ? "Sending…" : "Send"}
      </button>
      {res && !res.ok && <span className="text-xs text-red-700">{res.error}</span>}
    </div>
  );
}

export function DailyStatForm({ today, disabled }: { today: string; disabled: boolean }) {
  const [state, action, pending] = useActionState(saveDailyStat, null);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <label className="text-xs text-muted-foreground">
        Day
        <input type="date" name="date" defaultValue={today} className={`${inputClass} mt-1`} disabled={disabled} />
      </label>
      <label className="text-xs text-muted-foreground">
        Customers
        <input type="number" name="customers" min={0} className={`${inputClass} mt-1 w-28`} required disabled={disabled} />
      </label>
      <label className="text-xs text-muted-foreground">
        Sales (birr, optional)
        <input type="number" name="salesBirr" min={0} className={`${inputClass} mt-1 w-36`} disabled={disabled} />
      </label>
      <button className={buttonClass.primary} disabled={disabled || pending}>
        {pending ? "Saving…" : "Save"}
      </button>
      {state && <span className={`text-xs ${state.ok ? "text-emerald-700" : "text-red-700"}`}>{state.ok ? state.message : state.error}</span>}
    </form>
  );
}
