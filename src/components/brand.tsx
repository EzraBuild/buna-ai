import Link from "next/link";
import { cn } from "@/lib/utils";

/** Buna's mark: a roasted coffee bean with a cream seam. Original artwork. */
export function BeanMark({ className, title = "Buna", light = false }: { className?: string; title?: string; light?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} role="img" aria-label={title || undefined} aria-hidden={title ? undefined : true}>
      <ellipse cx="16" cy="16" rx="10.5" ry="14" transform="rotate(-28 16 16)" fill={light ? "#f1e6d6" : "#4a2c1d"} />
      <path d="M10.6 7.8c4.2 3.2 1.4 7.1 4.1 9.6 2.4 2.3 5.6 3 6.8 6.9" fill="none" stroke={light ? "#4a2c1d" : "#f1e6d6"} strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ href = "/", className, compact = false, light = false }: { href?: string; className?: string; compact?: boolean; light?: boolean }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2 rounded-md focus-visible:outline-offset-4", className)} aria-label="Buna home">
      <BeanMark light={light} title="" />
      {!compact && (
        <span className="flex items-baseline gap-1.5">
          <span className={cn("font-heading text-xl font-semibold", light ? "text-cream" : "text-roast")}>Buna</span>
          <span lang="am" className={cn("text-sm", light ? "text-crema/80" : "text-mocha")}>ቡና</span>
        </span>
      )}
    </Link>
  );
}

/** A thin steam line for brand moments (decorative). */
export function Steam({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 60 80" className={cn("h-20 w-14", className)} aria-hidden>
      <path d="M18 76c-8-10 8-16 0-28s8-18 0-30" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity=".35" />
      <path d="M38 76c-8-10 8-16 0-28s8-18 0-30" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" opacity=".2" />
    </svg>
  );
}
