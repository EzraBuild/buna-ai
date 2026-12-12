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
    <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 text-center" role="alert">
      <BeanMark className="mx-auto size-10" title="" />
      <h1 className="mt-3 text-2xl">This screen didn&apos;t load</h1>
      <p className="mt-2 text-sm text-muted-foreground">Something went wrong on our side. Your café&apos;s data is safe, and the developer has the details{error.digest ? ` (reference ${error.digest})` : ""}.</p>
      <button type="button" onClick={reset} className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-roast px-4 py-2 text-sm font-semibold text-cream hover:bg-espresso">
        <RotateCw className="size-4" aria-hidden /> Try again
      </button>
    </div>
  );
}
