import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Check } from "lucide-react";
import { viewPaths } from "@better-auth-ui/core";
import { Auth } from "@/components/auth/auth";
import { Logo } from "@/components/brand";
import { Notice } from "@/components/base";
import { ThemeToggle } from "@/components/theme";
import { CafeScene } from "@/components/landing/cafe-scene";
import { getSession } from "@/lib/auth";
import { env } from "@/lib/env";
import { safeRedirectPath } from "@/lib/safe-redirect";

const PATHS = new Set(Object.values(viewPaths.auth));
const TITLES: Record<string, string> = { "sign-in": "Sign in", "sign-up": "Create your account", "forgot-password": "Reset your password", "reset-password": "Choose a new password", "sign-out": "Signing out" };

export const metadata = { title: "Sign in" };

export default async function AuthPage({ params, searchParams }: { params: Promise<{ path: string }>; searchParams: Promise<{ expired?: string; redirectTo?: string }> }) {
  const { path } = await params;
  const sp = await searchParams;
  if (!PATHS.has(path)) notFound();
  // The sign-in form reads redirectTo from the address bar, so an unsafe one is cleaned there first.
  if (sp.redirectTo !== undefined) {
    const safe = safeRedirectPath(sp.redirectTo);
    if (safe !== sp.redirectTo) redirect(`/auth/${path}?redirectTo=${encodeURIComponent(safe)}${sp.expired ? "&expired=1" : ""}`);
  }
  if (path === "sign-in" || path === "sign-up") {
    const session = await getSession().catch(() => null);
    if (session) redirect(safeRedirectPath(sp.redirectTo));
  }
  const e = env();
  const google = Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
  const passwordLogin = process.env.ENABLE_PASSWORD_LOGIN === "1" && process.env.NODE_ENV !== "production";
  const entry = path === "sign-in" || path === "sign-up";
  const hiring = sp.redirectTo === "/app/hire";

  return (
    <main className="grid min-h-screen lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="relative hidden flex-col border-r border-line lg:flex">
        <div className="grid-lines pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(ellipse_at_45%_40%,black,transparent_72%)]" aria-hidden />
        <div className="relative flex h-12 items-center px-8">
          <Logo />
        </div>
        <div className="relative flex flex-1 items-center justify-center px-10">
          <CafeScene className="w-full max-w-[560px]" />
        </div>
        <div className="relative px-10 pb-10">
          <h2 className="text-4xl leading-[1.08] font-medium tracking-[-0.03em] text-balance">
            Give Buna a goal.
            <span className="block text-dim">Get customers through the door.</span>
          </h2>
          <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
            {["You approve every new offer", "Every customer counted", "Free to try"].map((t) => (
              <li key={t} className="inline-flex items-center gap-1.5">
                <Check className="size-3 text-good" aria-hidden />
                {t}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="flex flex-col">
        <header className="flex h-12 items-center justify-between border-b border-line px-5 sm:px-8">
          <Link href="/" className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-dim hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden /> Back
          </Link>
          <span className="lg:hidden">
            <Logo />
          </span>
          <ThemeToggle />
        </header>
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="w-full max-w-sm animate-rise">
            <div className="label-mono">{hiring ? "Step 0 · before the brief" : "Buna · for café owners"}</div>
            <h1 className="mt-2 text-3xl tracking-tight">{TITLES[path] ?? "Sign in"}</h1>
            <p className="mt-1.5 text-[13px] text-muted-foreground">{hiring ? "Sign in, then brief Buna like a new hire. It takes about five minutes." : "Your dashboard, your approvals and your café's numbers."}</p>
            <div className="mt-6 space-y-3">
              {sp.expired === "1" && <Notice tone="warn">Your session expired. Sign in again to pick up where you left off.</Notice>}
              {!google && !passwordLogin && entry && <Notice tone="bad">Sign-in isn&apos;t set up on this deployment yet: Google needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.</Notice>}
              {passwordLogin && entry && (
                <Notice tone="info">
                  Local development: email and password sign-in is on (<code className="font-mono text-[12px]">ENABLE_PASSWORD_LOGIN=1</code>). Production uses Google only.
                </Notice>
              )}
              <div className="[&_[data-slot=card]]:gap-4 [&_[data-slot=card]]:border-0 [&_[data-slot=card]]:bg-transparent [&_[data-slot=card]]:py-2 [&_[data-slot=card]]:shadow-none [&_[data-slot=card]]:ring-0 [&_[data-slot=card-content]]:px-0 [&_[data-slot=card-footer]]:px-0 [&_[data-slot=card-header]]:hidden">
                <Auth path={path} socialLayout="vertical" />
              </div>
            </div>
            <p className="mt-6 text-[12px] leading-relaxed text-dim">By signing in you agree that Buna processes your café&apos;s data to run its marketing. Customer data stays minimal: customers can see theirs with /mydata in the bot.</p>
          </div>
        </div>
        <footer className="flex h-10 items-center justify-between border-t border-line px-5 font-mono text-[10px] text-dim sm:px-8">
          <span lang="am">ቡና · Addis Ababa</span>
          <span>Google sign-in · Better Auth</span>
        </footer>
      </section>
    </main>
  );
}
