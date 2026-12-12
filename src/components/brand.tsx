import Link from "next/link";
import { cn } from "@/lib/utils";

/**
 * Buna's mark: a coffee bean in line art inside a square, drawn in currentColor so it
 * follows the theme. Original artwork.
 */
export function BeanMark({ className, title = "Buna", filled = false }: { className?: string; title?: string; filled?: boolean; light?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} role={title ? "img" : undefined} aria-label={title || undefined} aria-hidden={title ? undefined : true}>
      <rect x="0.5" y="0.5" width="23" height="23" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1" />
      <ellipse cx="12" cy="12" rx="5.2" ry="7.4" transform="rotate(-28 12 12)" fill="none" stroke={filled ? "var(--background)" : "currentColor"} strokeWidth="1.4" />
      <path d="M9.4 6.8c2.3 1.9.6 3.9 2.1 5.3 1.3 1.2 3 1.6 3.6 3.7" fill="none" stroke={filled ? "var(--background)" : "currentColor"} strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ href = "/", className, compact = false }: { href?: string; className?: string; compact?: boolean; light?: boolean }) {
  return (
    <Link href={href} className={cn("inline-flex items-center gap-2 focus-visible:outline-offset-4", className)} aria-label="Buna home">
      <BeanMark title="" className="size-5" />
      {!compact && (
        <span className="flex items-baseline gap-1.5">
          <span className="text-[15px] font-medium tracking-tight">Buna</span>
          <span lang="am" className="text-[13px] text-dim">
            ቡና
          </span>
        </span>
      )}
    </Link>
  );
}

/** A thin steam line for brand moments (decorative). */
export function Steam({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 60 80" className={cn("h-20 w-14", className)} aria-hidden>
      <path d="M18 76c-8-10 8-16 0-28s8-18 0-30" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity=".5" />
      <path d="M38 76c-8-10 8-16 0-28s8-18 0-30" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" opacity=".3" />
    </svg>
  );
}
