import Link from "next/link";
import { Marks } from "@/components/base";
import { Logo } from "@/components/brand";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center px-6">
      <div className="relative w-full max-w-md border border-line p-8">
        <Marks />
        <Logo />
        <div className="label-mono mt-8">404</div>
        <h1 className="mt-2 text-3xl tracking-tight">
          Nothing brewing here.<span className="block text-dim">The page moved or the link is old.</span>
        </h1>
        <div className="mt-6 flex gap-2">
          <Link href="/app" className="inline-flex h-9 items-center bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/85">
            Open the dashboard
          </Link>
          <Link href="/" className="inline-flex h-9 items-center border border-line-strong px-4 text-sm hover:bg-accent">
            Home
          </Link>
        </div>
      </div>
    </main>
  );
}
