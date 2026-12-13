import Link from "next/link";
import type { ElementType, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { InfoHint } from "@/components/drawer";

export { cn };

/**
 * Buna's building blocks (docs/DESIGN_SYSTEM.md): square white cards with L-shaped corner marks,
 * set apart by space on a warm off-white page; hairlines, clear type, small mono metadata, and the
 * coffee-orange accent only for what matters.
 */

/** Retired crosshair marks: kept so old imports compile, renders nothing. */
export function Marks(props: { className?: string }) {
  void props;
  return null;
}

/** L-shaped marks on the four corners of the nearest positioned parent (every card has them). */
export function Corners({ className }: { className?: string }) {
  const c = "pointer-events-none absolute size-2.5 border-foreground/35";
  return (
    <span className={cn("pointer-events-none absolute -inset-px", className)} aria-hidden>
      <span className={cn(c, "left-0 top-0 border-l border-t")} />
      <span className={cn(c, "right-0 top-0 border-r border-t")} />
      <span className={cn(c, "bottom-0 left-0 border-b border-l")} />
      <span className={cn(c, "bottom-0 right-0 border-b border-r")} />
    </span>
  );
}

export function MonoLabel({ children, className, as: Tag = "span" }: { children: ReactNode; className?: string; as?: ElementType }) {
  return <Tag className={cn("label-mono", className)}>{children}</Tag>;
}

/** Title, a hairline that fills the row, then "02 / 05". */
export function SectionHead({ title, index, total, id, className }: { title: ReactNode; index?: number; total?: number; id?: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-4", className)}>
      <h2 id={id} className="shrink-0 text-lg tracking-tight">
        {title}
      </h2>
      {index !== undefined && total !== undefined && <span className="sr-only">{`Section ${index} of ${total}`}</span>}
    </div>
  );
}

/** Two-tone headline: the second phrase is dimmed. */
export function TwoTone({ lead, rest, as: Tag = "h2", className }: { lead: ReactNode; rest?: ReactNode; as?: ElementType; className?: string }) {
  return (
    <Tag className={cn("tracking-tight", className)}>
      {lead} {rest && <span className="text-dim">{rest}</span>}
    </Tag>
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={cn("inline-flex h-5 min-w-5 items-center justify-center rounded-md border border-line-strong px-1 font-mono text-[10px] text-muted-foreground", className)}>{children}</kbd>;
}

/** A window frame around real UI (Ebb's hero). */
export function ProductWindow({ title, children, className, bodyClassName }: { title: ReactNode; children: ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <figure className={cn("relative overflow-hidden border border-line bg-card", className)}>
      <div className="flex h-9 items-center justify-between border-b border-line px-3">
        <span className="label-mono normal-case tracking-normal text-muted-foreground">{title}</span>
        <span className="flex items-center gap-3 text-dim" aria-hidden>
          <span className="h-px w-2.5 bg-current" />
          <span className="size-2.5 border border-current" />
          <svg viewBox="0 0 10 10" className="size-2.5">
            <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" strokeWidth="1.2" />
          </svg>
        </span>
      </div>
      <div className={bodyClassName}>{children}</div>
    </figure>
  );
}

export function Card({ children, className, title, action, description, id, label, flush }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode; description?: ReactNode; id?: string; label?: ReactNode; flush?: boolean }) {
  return (
    <section id={id} className={cn("relative min-w-0 scroll-mt-20 border border-line bg-card", !flush && "p-5", className)}>
      <Corners />
      {(title || action || label) && (
        <div className={cn("mb-4 flex flex-wrap items-start justify-between gap-x-3 gap-y-2", flush && "mb-0 border-b border-line px-5 py-4")}>
          <div className="min-w-0">
            {label && <div className="label-mono mb-0.5">{label}</div>}
            {title && <h2 className="text-[15px] font-semibold tracking-tight text-foreground">{title}</h2>}
            {description && <p className="mt-1 text-[13px] text-muted-foreground">{description}</p>}
          </div>
          {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, action, eyebrow, info }: { title: string; subtitle?: ReactNode; action?: ReactNode; eyebrow?: ReactNode; info?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 max-w-3xl">
        {eyebrow && <div className="label-mono mb-1">{eyebrow}</div>}
        <h1 className="flex items-center gap-3 text-[26px] tracking-tight sm:text-[30px]">
          {title}
          {info && <InfoHint>{info}</InfoHint>}
        </h1>
        {subtitle && <p className="mt-1.5 text-[15px] text-muted-foreground">{subtitle}</p>}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}

const chipTones = {
  neutral: "border-line-strong bg-card text-muted-foreground",
  good: "border-good/30 bg-good/[0.08] text-good",
  warn: "border-warn/30 bg-warn/[0.08] text-warn",
  bad: "border-bad/30 bg-bad/[0.08] text-bad",
  info: "border-info/30 bg-info/[0.07] text-info",
  brand: "border-crema/35 bg-crema/[0.08] text-crema",
  accent: "border-crema bg-crema text-crema-foreground",
  solid: "border-foreground bg-foreground text-background",
} as const;
export type Tone = keyof typeof chipTones;

/** Status tag: square, a hairline and a light tint. Always carries a word, never colour alone. */
export function Badge({ children, tone = "neutral", className, dashed, mono }: { children: ReactNode; tone?: Tone; className?: string; dashed?: boolean; mono?: boolean }) {
  return (
    <span className={cn("inline-flex h-6 items-center gap-1 border px-2 text-xs font-medium whitespace-nowrap", mono && "font-mono text-[11px] tabular-nums", dashed && "border-dashed border-line-strong", chipTones[tone], className)}>
      {children}
    </span>
  );
}
export const Chip = Badge;

export function Stat({ label, value, hint, tone, children }: { label: ReactNode; value: ReactNode; hint?: ReactNode; tone?: "good" | "warn" | "bad"; children?: ReactNode }) {
  const color = tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : "text-foreground";
  return (
    <div className="relative isolate min-w-0 border border-line bg-card p-5">
      <span className="dot-field" aria-hidden />
      <Corners />
      <div className="label-mono">{label}</div>
      <div className={cn("mt-2 text-[28px] leading-none font-semibold tracking-tight", color)}>{value}</div>
      {hint && <div className="mt-2 text-xs text-muted-foreground">{hint}</div>}
      {children}
    </div>
  );
}

export function Empty({ title, children, action, icon, className }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <div className={cn("relative border border-dashed border-line-strong px-6 py-8 text-center", className)}>
      {icon && <div className="mx-auto mb-3 grid size-9 place-items-center border border-line bg-card text-muted-foreground">{icon}</div>}
      <p className="text-sm font-medium">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">{children}</div>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

const btn = "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-45";
export const buttonClass = {
  primary: cn(btn, "h-9 bg-primary px-4 text-primary-foreground hover:bg-primary/85"),
  accent: cn(btn, "h-9 bg-crema px-4 text-crema-foreground hover:bg-crema/90"),
  secondary: cn(btn, "h-9 border border-line-strong bg-card px-4 text-foreground hover:bg-accent"),
  ghost: cn(btn, "h-8 px-2.5 text-muted-foreground hover:bg-accent hover:text-foreground"),
  danger: cn(btn, "h-8 border border-bad/30 px-3 text-bad hover:bg-bad/10"),
  small: cn(btn, "h-7 border border-line-strong bg-card px-2.5 text-xs text-foreground hover:bg-accent"),
};

export function ButtonLink({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: keyof typeof buttonClass; className?: string }) {
  return (
    <Link href={href} className={cn(buttonClass[variant], className)}>
      {children}
    </Link>
  );
}

export const inputClass =
  "w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-dim transition-colors hover:border-line-strong focus-visible:border-crema focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-crema disabled:opacity-60";

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="label-mono mb-1.5 block">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function Notice({ tone = "info", children, className }: { tone?: "info" | "warn" | "bad" | "good"; children: ReactNode; className?: string }) {
  const styles = {
    info: "border-l-info bg-info/[0.06]",
    warn: "border-l-warn bg-warn/[0.07]",
    bad: "border-l-bad bg-bad/[0.07]",
    good: "border-l-good bg-good/[0.06]",
  };
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cn("rounded-xl border border-l-[3px] border-line px-4 py-3 text-[13px] text-foreground", styles[tone], className)}>
      {children}
    </div>
  );
}

export function Table({ head, children, caption, className, compact = false }: { head: ReactNode[]; children: ReactNode; caption?: string; className?: string; compact?: boolean }) {
  return (
    <div className={cn("overflow-x-auto rounded-xl border border-line bg-card", className)}>
      <table className={cn("w-full text-left text-[13px]", !compact && "min-w-[560px]")}>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead className="bg-raised/60">
          <tr className="border-b border-line">
            {head.map((h, i) => (
              <th key={i} scope="col" className="label-mono h-9 px-3 font-medium whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line [&_td]:h-10 [&_td]:px-3 [&_td]:py-2 [&_tr]:transition-colors [&_tr:hover]:bg-faint">{children}</tbody>
      </table>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-faint", className)} aria-hidden />;
}

/** A small, still status dot (no pulsing): state is said in words next to it. */
export function LiveDot({ className, tone = "good" }: { className?: string; tone?: "good" | "warn" | "bad" | "crema" }) {
  const c = tone === "crema" ? "bg-crema" : tone === "warn" ? "bg-warn" : tone === "bad" ? "bg-bad" : "bg-good";
  return <span className={cn("inline-block size-1.5 rounded-full", c, className)} aria-hidden />;
}
