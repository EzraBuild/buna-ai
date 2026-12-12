import Link from "next/link";
import { BeanMark } from "@/components/brand";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <div className="max-w-md text-center">
        <BeanMark className="mx-auto size-12" title="" />
        <h1 className="mt-4 text-3xl">Nothing brewing here</h1>
        <p className="mt-2 text-muted-foreground">That page doesn&apos;t exist. It may have moved, or the link is old.</p>
        <div className="mt-6 flex justify-center gap-2">
          <Link href="/" className="rounded-xl border border-input bg-card px-4 py-2 text-sm font-medium hover:bg-secondary">Home</Link>
          <Link href="/app" className="rounded-xl bg-roast px-4 py-2 text-sm font-semibold text-cream hover:bg-espresso">Open the dashboard</Link>
        </div>
      </div>
    </main>
  );
}
