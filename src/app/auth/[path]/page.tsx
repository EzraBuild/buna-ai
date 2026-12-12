import { notFound, redirect } from "next/navigation";
import { viewPaths } from "@better-auth-ui/core";
import { Auth } from "@/components/auth/auth";
import { BeanMark, Logo, Steam } from "@/components/brand";
import { getSession } from "@/lib/auth";
import { env } from "@/lib/env";

const PATHS = new Set(Object.values(viewPaths.auth));

export const metadata = { title: "Sign in" };

export default async function AuthPage({ params, searchParams }: { params: Promise<{ path: string }>; searchParams: Promise<{ expired?: string; redirectTo?: string }> }) {
  const { path } = await params;
  const sp = await searchParams;
  if (!PATHS.has(path)) notFound();
  if (path === "sign-in" || path === "sign-up") {
    const session = await getSession().catch(() => null);
    if (session) redirect(sp.redirectTo && sp.redirectTo.startsWith("/") ? sp.redirectTo : "/app");
  }
  const e = env();
  const google = Boolean(e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
  const passwordLogin = process.env.ENABLE_PASSWORD_LOGIN === "1" && process.env.NODE_ENV !== "production";

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-roast text-cream lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="grain absolute inset-0 opacity-40" aria-hidden />
        <Logo className="relative" light />
        <div className="relative max-w-md">
          <Steam className="mb-2 text-crema" />
          <p className="font-heading text-4xl leading-tight">You give Buna a goal. It gives you customers you can count.</p>
          <p className="mt-4 text-crema/80">Plans, posts on Facebook, Instagram, TikTok and Telegram, answers customers, and asks you only about what matters.</p>
        </div>
        <p lang="am" className="relative text-sm text-crema/70">ቡና · ለአዲስ አበባ ካፌዎች የማርኬቲንግ ሠራተኛ</p>
      </section>

      <section className="flex flex-col items-center justify-center px-5 py-10">
        <div className="mb-8 lg:hidden">
          <Logo />
        </div>
        <div className="w-full max-w-sm animate-rise space-y-4">
          {sp.expired === "1" && (
            <div role="status" className="rounded-xl border border-warn/30 bg-[#fdf3e3] px-4 py-3 text-sm text-[#6b3d05]">
              Your session expired. Sign in again to pick up where you left off.
            </div>
          )}
          {!google && !passwordLogin && (path === "sign-in" || path === "sign-up") && (
            <div role="alert" className="rounded-xl border border-bad/30 bg-[#fbeef0] px-4 py-3 text-sm text-[#6d1426]">
              Sign-in isn&apos;t set up on this deployment yet: Google needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.
            </div>
          )}
          {passwordLogin && (path === "sign-in" || path === "sign-up") && (
            <div className="flex items-start gap-2 rounded-xl border border-border bg-secondary/60 px-4 py-3 text-xs text-muted-foreground">
              <BeanMark className="size-4 shrink-0" title="" />
              <span>
                Local development: email and password sign-in is on (<code>ENABLE_PASSWORD_LOGIN=1</code>). Production uses Google only.
              </span>
            </div>
          )}
          <Auth path={path} socialLayout="vertical" />
          <p className="text-center text-xs text-muted-foreground">By signing in you agree that Buna processes your café&apos;s data to run its marketing. Customer data stays minimal: see /mydata in the bot.</p>
        </div>
      </section>
    </main>
  );
}
