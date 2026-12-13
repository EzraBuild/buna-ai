"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { buttonClass, Field, inputClass, Notice } from "@/components/base";
import type { ActionResult } from "./actions";
import * as actions from "./actions";
import type { MenuItemDraft } from "@/lib/agents/reader";

function Result({ state }: { state: ActionResult | null }) {
  if (!state) return null;
  return state.ok ? (state.message ? <p className="text-sm text-good">{state.message}</p> : null) : <p className="text-sm text-bad">{state.error}</p>;
}

function Form({
  action,
  children,
  submit,
  disabled,
  className,
}: {
  action: (s: ActionResult | null, f: FormData) => Promise<ActionResult>;
  children: ReactNode;
  submit: string;
  disabled?: boolean;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction}>
      <fieldset disabled={disabled || pending} className={className ?? "space-y-3"}>
        {children}
        <div className="flex items-center gap-3">
          <button className={buttonClass.primary}>{pending ? "Working…" : submit}</button>
          <Result state={state} />
        </div>
      </fieldset>
    </form>
  );
}

export function ActionButton({ run, label, confirm, className, disabled }: { run: () => Promise<ActionResult>; label: string; confirm?: string; className?: string; disabled?: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending || disabled}
        className={className ?? buttonClass.small}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          start(async () => {
            const r = await run();
            setError(r.ok ? null : r.error);
          });
        }}
      >
        {pending ? "…" : label}
      </button>
      {error && <span className="text-xs text-bad">{error}</span>}
    </span>
  );
}

type Hours = Record<string, { open: string; close: string } | null>;

/** A titled group of fields in a form. */
function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-[14px] font-semibold tracking-tight">{title}</h3>
        {hint && <p className="text-[13px] text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

export function DetailsForm(props: {
  disabled: boolean;
  b: { name: string; language: string; address: string | null; reviewLink: string | null; avgSpendBirr: number; latitude: number; longitude: number; privacyRegistered: boolean; hours: Hours };
}) {
  const { b } = props;
  const days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  return (
    <Form action={actions.saveDetails} submit="Save details" disabled={props.disabled} className="space-y-6">
      <Group title="The café">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Café name">
            <input name="name" defaultValue={b.name} className={inputClass} required />
          </Field>
          <Field label="Your language for briefs and approvals">
            <select name="language" defaultValue={b.language} className={inputClass}>
              <option value="en">English</option>
              <option value="am">አማርኛ</option>
            </select>
          </Field>
          <Field label="Address">
            <input name="address" defaultValue={b.address ?? ""} className={inputClass} placeholder="Bole, near Edna Mall" />
          </Field>
          <Field label="Average spend per customer (birr)">
            <input name="avgSpendBirr" type="number" min={1} defaultValue={b.avgSpendBirr} className={inputClass} />
          </Field>
        </div>
        <Field label="Google Maps review link" hint="Everyone who rates a visit gets this link.">
          <input name="reviewLink" defaultValue={b.reviewLink ?? ""} className={inputClass} placeholder="https://g.page/r/…/review" />
        </Field>
      </Group>

      <Group title="Location" hint="For the weather forecast the Scout reads.">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Latitude">
            <input name="latitude" type="number" step="0.0001" defaultValue={b.latitude} className={inputClass} />
          </Field>
          <Field label="Longitude">
            <input name="longitude" type="number" step="0.0001" defaultValue={b.longitude} className={inputClass} />
          </Field>
        </div>
      </Group>

      <Group title="Opening hours">
        <div className="divide-y divide-line border border-line">
          {days.map((d) => (
            <div key={d} className="grid grid-cols-[3rem_minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 text-sm">
              <span className="capitalize text-muted-foreground">{d}</span>
              <input name={`${d}_open`} type="time" aria-label={`${d} opens`} defaultValue={b.hours[d]?.open ?? "07:00"} className={`${inputClass} py-1.5`} />
              <span className="text-muted-foreground">to</span>
              <input name={`${d}_close`} type="time" aria-label={`${d} closes`} defaultValue={b.hours[d]?.close ?? "21:00"} className={`${inputClass} py-1.5`} />
              <label className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                <input type="checkbox" name={`${d}_closed`} defaultChecked={b.hours[d] === null} /> Closed
              </label>
            </div>
          ))}
        </div>
      </Group>

      <label className="flex items-start gap-3 border border-line p-3 text-sm">
        <input type="checkbox" name="privacyRegistered" defaultChecked={b.privacyRegistered} className="mt-1" />
        <span className="text-muted-foreground">
          <span className="font-medium text-foreground">Registered as a data controller</span> with the Ethiopian Communications Authority (Personal Data Protection Proclamation No. 1321/2024).
        </span>
      </label>
    </Form>
  );
}

export function SettingsForm(props: {
  disabled: boolean;
  s: { autonomyLevel: number; loyaltyStampsGoal: number; loyaltyReward: string; holdoutPercent: number; winbackEnabled: boolean; birthdayEnabled: boolean; tables: number; maxPartySize: number };
}) {
  const { s } = props;
  return (
    <Form action={actions.saveSettings} submit="Save settings" disabled={props.disabled}>
      <Field label="Autonomy level" hint="Important actions (new offers, budget changes, messaging all customers) always wait for you.">
        <select name="autonomyLevel" defaultValue={s.autonomyLevel} className={inputClass}>
          <option value={1}>1 · Assist: Buna asks before every post</option>
          <option value={2}>2 · Trusted: posts on time if you haven&apos;t answered, makes notable changes</option>
          <option value={3}>3 · Autopilot: all routine and notable work, reported in the brief</option>
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Loyalty: stamps for a reward">
          <input name="loyaltyStampsGoal" type="number" min={3} max={30} defaultValue={s.loyaltyStampsGoal} className={inputClass} />
        </Field>
        <Field label="Loyalty reward">
          <input name="loyaltyReward" defaultValue={s.loyaltyReward} className={inputClass} />
        </Field>
        <Field label="Tables">
          <input name="tables" type="number" min={1} defaultValue={s.tables} className={inputClass} />
        </Field>
        <Field label="Largest party for a booking">
          <input name="maxPartySize" type="number" min={1} defaultValue={s.maxPartySize} className={inputClass} />
        </Field>
        <Field label="Holdout group (%)" hint="A random share of opted-in customers gets no win-back offers, so Buna can measure real lift.">
          <input name="holdoutPercent" type="number" min={0} max={30} defaultValue={s.holdoutPercent} className={inputClass} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="winbackEnabled" defaultChecked={s.winbackEnabled} /> Win-back: one come-back offer to opted-in customers who haven&apos;t visited in 30 days (at most one a month)
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="birthdayEnabled" defaultChecked={s.birthdayEnabled} /> Birthday-month offer for customers who shared their birth month
      </label>
    </Form>
  );
}

export function MenuPhotoForm({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(async (s: ActionResult | null, f: FormData) => {
    const r = await actions.uploadMenuPhoto(s, f);
    if (r.ok && r.importId) router.replace(`/app/setup?import=${r.importId}#menu`);
    return r;
  }, null);
  return (
    <form action={formAction} className="space-y-2">
      <fieldset disabled={disabled || pending} className="flex flex-wrap items-center gap-2">
        <input name="photo" type="file" accept="image/*" capture="environment" className="text-sm" required />
        <button className={buttonClass.primary}>{pending ? "Reading the menu…" : "Read menu photo"}</button>
      </fieldset>
      <Result state={state} />
    </form>
  );
}

export function MenuTextForm({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(async (s: ActionResult | null, f: FormData) => {
    const r = await actions.importMenuText(s, f);
    if (r.ok && r.importId) router.replace(`/app/setup?import=${r.importId}#menu`);
    return r;
  }, null);
  return (
    <form action={formAction} className="space-y-2">
      <fieldset disabled={disabled || pending} className="space-y-2">
        <textarea name="text" rows={4} className={inputClass} placeholder={"Macchiato 60\nShiro 180\nAvocado juice 120"} />
        <button className={buttonClass.secondary}>{pending ? "Reading…" : "Read pasted menu"}</button>
      </fieldset>
      <Result state={state} />
    </form>
  );
}

export function ImportReview({ importId, items: initial, disabled }: { importId: string; items: MenuItemDraft[]; disabled: boolean }) {
  const [items, setItems] = useState(initial);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const router = useRouter();
  const update = (i: number, patch: Partial<MenuItemDraft>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch, unclear: x.unclear.filter((u) => !(u in patch) && !(u === "price" && "priceBirr" in patch)) } : x)));
  return (
    <div className="space-y-3">
      <Notice tone="warn">Check every item before saving. Fields marked in amber were unclear in the photo.</Notice>
      <div className="space-y-2">
        {items.map((it, i) => (
          <div key={i} className="grid grid-cols-12 items-center gap-2 rounded-lg border border-border p-2 text-sm">
            <input className={`${inputClass} col-span-12 sm:col-span-4 ${it.unclear.includes("name") ? "border-warn bg-warn/10" : ""}`} value={it.name} onChange={(e) => update(i, { name: e.target.value })} />
            <input className={`${inputClass} col-span-6 sm:col-span-3`} value={it.nameAm ?? ""} placeholder="ስም (optional)" onChange={(e) => update(i, { nameAm: e.target.value || null })} />
            <input
              type="number"
              className={`${inputClass} col-span-3 sm:col-span-2 ${it.unclear.includes("price") ? "border-warn bg-warn/10" : ""}`}
              value={it.priceBirr ?? ""}
              placeholder="birr"
              onChange={(e) => update(i, { priceBirr: e.target.value === "" ? null : Number(e.target.value) })}
            />
            <label className={`col-span-2 flex items-center gap-1 text-xs ${it.unclear.includes("fasting") ? "text-warn" : "text-muted-foreground"}`}>
              <input type="checkbox" checked={it.fastingFriendly} onChange={(e) => update(i, { fastingFriendly: e.target.checked })} /> fasting
            </label>
            <button type="button" className="col-span-1 text-xs text-bad" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}>
              ✕
            </button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className={buttonClass.primary}
          disabled={disabled || pending || items.length === 0}
          onClick={() =>
            start(async () => {
              const r = await actions.saveImport(importId, JSON.stringify(items));
              setResult(r);
              if (r.ok) router.replace("/app/setup#menu");
            })
          }
        >
          {pending ? "Saving…" : `Save ${items.length} items`}
        </button>
        <ActionButton run={() => actions.discardImport(importId)} label="Discard" className={buttonClass.secondary} disabled={disabled} />
        <Result state={result} />
      </div>
    </div>
  );
}

export type MenuRow = { id?: string; name: string; nameAm: string | null; category: string; priceBirr: number; costFloorBirr: number; fastingFriendly: boolean; available: boolean; neverDiscount: boolean; pinned: boolean };

export function MenuItemForm({ item, disabled }: { item?: MenuRow; disabled: boolean }) {
  const [state, formAction, pending] = useActionState(actions.saveMenuItem, null);
  return (
    <form action={formAction} className="grid grid-cols-12 items-center gap-2 py-2 text-sm">
      {item?.id && <input type="hidden" name="id" value={item.id} />}
      <input name="name" defaultValue={item?.name} placeholder="Item" className={`${inputClass} col-span-6 sm:col-span-3`} required disabled={disabled} />
      <input name="nameAm" defaultValue={item?.nameAm ?? ""} placeholder="ስም" className={`${inputClass} col-span-6 sm:col-span-2`} disabled={disabled} />
      <input name="category" defaultValue={item?.category ?? "coffee"} className={`${inputClass} col-span-4 sm:col-span-1`} disabled={disabled} />
      <input name="priceBirr" type="number" step="0.01" defaultValue={item?.priceBirr} placeholder="Price" title="Price (birr)" className={`${inputClass} col-span-4 sm:col-span-1`} required disabled={disabled} />
      <input name="costFloorBirr" type="number" step="0.01" defaultValue={item?.costFloorBirr} placeholder="Floor" title="Cost floor (birr): no offer sells below this" className={`${inputClass} col-span-4 sm:col-span-1`} required disabled={disabled} />
      <div className="col-span-12 flex flex-wrap items-center gap-3 text-xs text-muted-foreground sm:col-span-3">
        <label className="flex items-center gap-1"><input type="checkbox" name="fastingFriendly" defaultChecked={item?.fastingFriendly} disabled={disabled} /> fasting</label>
        <label className="flex items-center gap-1"><input type="checkbox" name="available" defaultChecked={item?.available ?? true} disabled={disabled} /> available</label>
        <label className="flex items-center gap-1"><input type="checkbox" name="neverDiscount" defaultChecked={item?.neverDiscount} disabled={disabled} /> never discount</label>
        <label className="flex items-center gap-1"><input type="checkbox" name="pinned" defaultChecked={item?.pinned} disabled={disabled} /> pinned</label>
      </div>
      <div className="col-span-12 flex items-center gap-2 sm:col-span-1">
        <button className={buttonClass.small} disabled={disabled || pending}>{pending ? "…" : item?.id ? "Save" : "Add"}</button>
        {item?.id && <ActionButton run={() => actions.deleteMenuItem(item.id!)} label="✕" confirm={`Delete ${item.name}?`} disabled={disabled} />}
      </div>
      {state && !state.ok && <p className="col-span-12 text-xs text-bad">{state.error}</p>}
      {state?.ok && state.message && <p className="col-span-12 text-xs text-good">{state.message}</p>}
    </form>
  );
}

export function VoiceForm({ disabled }: { disabled: boolean }) {
  return (
    <Form action={actions.addVoiceExamples} submit="Add examples" disabled={disabled}>
      <textarea name="posts" rows={5} className={inputClass} placeholder={"Paste a few of your past posts. Separate them with a blank line.\n\nFresh macchiato and warm sambusa waiting for you ☕\n\nዛሬ ከሰዓት በኋላ ይምጡ!"} />
    </Form>
  );
}

export function StaffForm({ disabled }: { disabled: boolean }) {
  return (
    <Form action={actions.addStaff} submit="Add staff" disabled={disabled} className="flex flex-wrap items-end gap-2">
      <Field label="Staff name">
        <input name="name" className={inputClass} placeholder="Hanna" required />
      </Field>
    </Form>
  );
}

export function CompetitorForm({ disabled }: { disabled: boolean }) {
  return (
    <Form action={actions.addCompetitor} submit="Watch" disabled={disabled}>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Name">
          <input name="name" className={inputClass} placeholder="Café next door" required />
        </Field>
        <Field label="Public Telegram channel">
          <input name="handle" className={inputClass} placeholder="@cafenextdoor" required />
        </Field>
      </div>
    </Form>
  );
}

export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <a href={url} target="_blank" rel="noreferrer" className="break-all font-mono text-xs text-roast underline">
        {url}
      </a>
      <button
        type="button"
        className={buttonClass.small}
        onClick={async () => {
          await navigator.clipboard.writeText(url);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </span>
  );
}
