import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { getAccess } from "@/lib/access";
import { db } from "@/lib/db";
import { Field, Marks, Notice, inputClass } from "@/components/base";
import { Logo } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";
import { CafeScene } from "@/components/landing/cafe-scene";
import { createCafe, exploreDemo } from "./actions";

export const metadata = { title: "Welcome" };

export default async function Welcome({ searchParams }: { searchParams: Promise<{ error?: string; new?: string }> }) {
  const user = await requireUser();
  const { error, new: fresh } = await searchParams;
  // Someone with a café goes to it, unless they asked to set up a new one (a demo viewer hiring Buna for real).
  const access = await getAccess();
  if (access && fresh !== "1") redirect("/app");
  const demo = access ? null : await db.business.findFirst({ where: { isDemo: true } });
  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="relative hidden flex-col border-r border-line lg:flex">
        <div className="grid-lines pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_45%_40%,black,transparent_72%)]" aria-hidden />
        <div className="relative flex h-12 items-center px-8">
          <Logo />
        </div>
        <div className="relative flex flex-1 items-center justify-center px-10">
          <CafeScene className="w-full max-w-[520px]" />
        </div>
        <p className="relative px-10 pb-10 font-mono text-[11px] text-dim">Two minutes to set up the café. Five to brief Buna.</p>
      </section>
      <section className="flex flex-col">
        <header className="flex h-12 items-center justify-between border-b border-line px-5 sm:px-8">
          <span className="lg:hidden">
            <Logo />
          </span>
          <span className="label-mono max-lg:hidden">Welcome</span>
          <ThemeToggle />
        </header>
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="w-full max-w-md animate-rise">
            <div className="label-mono">Signed in as {user.email}</div>
            <h1 className="mt-2 text-3xl tracking-tight">
              Welcome, {user.name.split(" ")[0]}.<span className="block text-dim">Let&apos;s set up your café.</span>
            </h1>
            <div className="mt-6 space-y-3">
              {error === "name" && <Notice tone="bad">Please enter a café name (2 to 60 characters).</Notice>}
              {error === "nodemo" && <Notice tone="warn">The demo café isn&apos;t seeded on this deployment yet.</Notice>}
            </div>
            <form action={createCafe} className="relative mt-4 space-y-4 border border-line bg-card p-5">
              {access && <input type="hidden" name="new" value="1" />}
              <Marks />
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-dim">01</span>
                <span className="font-mono text-[10px] uppercase tracking-wider text-crema">recommended</span>
              </div>
              <h2 className="-mt-2 text-base font-medium tracking-tight">Hire Buna for your café</h2>
              <Field label="Café name">
                <input name="name" required minLength={2} maxLength={60} className={inputClass} placeholder="Tomoca Bole" />
              </Field>
              <Field label="Language for your briefs and approvals">
                <select name="language" className={inputClass} defaultValue="en">
                  <option value="en">English</option>
                  <option value="am">አማርኛ (Amharic)</option>
                </select>
              </Field>
              <button className="inline-flex h-9 items-center gap-1.5 bg-crema px-4 text-sm font-medium text-crema-foreground transition-colors hover:bg-crema/85">
                Create my café <ArrowRight className="size-4" aria-hidden />
              </button>
            </form>
            {access && (
              <a href="/app" className="mt-3 inline-block text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                Back to {access.business.name}
              </a>
            )}
            {demo && (
              <form action={exploreDemo} className="mt-3 border border-line p-5">
                <span className="font-mono text-[11px] text-dim">02</span>
                <h2 className="mt-1 text-base font-medium tracking-tight">Look around {demo.name} first</h2>
                <p className="mt-1 text-[13px] text-muted-foreground">A café with a goal, a plan, a simulated month of posts and codes, and a replan. Read-only.</p>
                <button className="mt-3 inline-flex h-9 items-center border border-line-strong px-4 text-sm transition-colors hover:bg-accent">Open the demo café</button>
              </form>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
