"use client";

import { useEffect } from "react";
import { RotateCw } from "lucide-react";
import { BeanMark } from "@/components/brand";

/** A screen failed to load: say so plainly, offer a retry, and keep the error for the developer. */
export default function DashboardError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[dashboard]", error);
  }, [error]);
  return (
    <div className="hatch relative max-w-xl border border-line border-l-2 border-l-bad bg-card p-6" role="alert">
      <div className="flex items-center gap-2">
        <BeanMark className="size-5 text-muted-foreground" title="" />
        <span className="label-mono">Error{error.digest ? ` · ref ${error.digest}` : ""}</span>
      </div>
      <h1 className="mt-3 text-2xl tracking-tight">This screen didn&apos;t load.</h1>
      <p className="mt-2 text-[13px] text-muted-foreground">Something went wrong on our side. Your café&apos;s data is safe, and the developer has the details. Try again, or open another screen from the menu.</p>
      <button type="button" onClick={reset} className="mt-5 inline-flex h-9 items-center gap-1.5 bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/85">
        <RotateCw className="size-4" aria-hidden /> Try again
      </button>
    </div>
  );
}
