import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export { cn };

/** Buna's shared building blocks, on the brand tokens in globals.css. */

export function Card({ children, className, title, action, description, id }: { children: ReactNode; className?: string; title?: ReactNode; action?: ReactNode; description?: ReactNode; id?: string }) {
  return (
    <section id={id} className={cn("scroll-mt-20 rounded-2xl border border-border bg-card p-4 shadow-[0_1px_0_rgba(74,44,29,0.04)] sm:p-5", className)}>
      {(title || action) && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            {title && <h2 className="font-sans text-[15px] font-semibold tracking-normal text-foreground">{title}</h2>}
            {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, action, eyebrow }: { title: string; subtitle?: ReactNode; action?: ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="max-w-2xl">
        {eyebrow && <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-mocha">{eyebrow}</p>}
        <h1 className="text-3xl text-espresso sm:text-[2rem]">{title}</h1>
        {subtitle && <p className="mt-1.5 text-[15px] text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

const badgeTones = {
  neutral: "bg-secondary text-secondary-foreground",
  good: "bg-[#e7f4ec] text-good ring-1 ring-good/25",
  warn: "bg-[#fdf3e3] text-warn ring-1 ring-warn/25",
  bad: "bg-[#fbeef0] text-bad ring-1 ring-bad/25",
  info: "bg-[#eef3f8] text-[#2e4a66] ring-1 ring-[#2e4a66]/20",
  brand: "bg-roast text-cream",
  accent: "bg-cherry text-white",
} as const;

export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: keyof typeof badgeTones; className?: string }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap", badgeTones[tone], className)}>{children}</span>;
}

export function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "good" | "warn" | "bad" }) {
  const color = tone === "good" ? "text-good" : tone === "warn" ? "text-warn" : tone === "bad" ? "text-bad" : "text-espresso";
  return (
    <div className="rounded-2xl border border-border bg-card p-4">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className={cn("mt-1 font-heading text-3xl tabular-nums", color)}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

export function Empty({ title, children, action, icon }: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-latte/70 bg-cream/60 px-6 py-8 text-center">
      {icon && <div className="mx-auto mb-2 grid size-10 place-items-center rounded-full bg-secondary text-mocha">{icon}</div>}
      <p className="font-heading text-lg text-espresso">{title}</p>
      {children && <div className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export const buttonClass = {
  primary: "inline-flex items-center justify-center gap-1.5 rounded-xl bg-roast px-4 py-2 text-sm font-semibold text-cream transition hover:bg-espresso disabled:cursor-not-allowed disabled:opacity-50",
  accent: "inline-flex items-center justify-center gap-1.5 rounded-xl bg-cherry px-4 py-2 text-sm font-semibold text-white transition hover:bg-cherry-dark disabled:cursor-not-allowed disabled:opacity-50",
  secondary: "inline-flex items-center justify-center gap-1.5 rounded-xl border border-input bg-card px-4 py-2 text-sm font-medium text-espresso transition hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50",
  danger: "inline-flex items-center justify-center rounded-lg border border-bad/30 bg-card px-3 py-1.5 text-sm font-medium text-bad transition hover:bg-[#fbeef0] disabled:opacity-50",
  small: "inline-flex items-center justify-center gap-1 rounded-lg border border-input bg-card px-2.5 py-1 text-xs font-medium text-espresso transition hover:bg-secondary disabled:opacity-50",
};

export function ButtonLink({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: "primary" | "secondary" | "accent"; className?: string }) {
  return (
    <Link href={href} className={cn(buttonClass[variant], className)}>
      {children}
    </Link>
  );
}

export const inputClass =
  "w-full rounded-xl border border-input bg-card px-3 py-2 text-sm text-espresso placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:opacity-60";

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-espresso">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "bad" | "good"; children: ReactNode }) {
  const styles = {
    info: "border-[#2e4a66]/20 bg-[#eef3f8] text-[#22374d]",
    warn: "border-warn/30 bg-[#fdf3e3] text-[#5c3504]",
    bad: "border-bad/30 bg-[#fbeef0] text-[#6d1426]",
    good: "border-good/30 bg-[#e7f4ec] text-[#14513a]",
  };
  return (
    <div role={tone === "bad" ? "alert" : "status"} className={cn("rounded-xl border px-4 py-3 text-sm", styles[tone])}>
      {children}
    </div>
  );
}

export function Table({ head, children, caption }: { head: ReactNode[]; children: ReactNode; caption?: string }) {
  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[540px] text-left text-sm">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            {head.map((h, i) => (
              <th key={i} scope="col" className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/70">{children}</tbody>
      </table>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-xl bg-secondary/80", className)} aria-hidden />;
}
