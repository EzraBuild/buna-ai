import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { getSessionCookie } from "better-auth/cookies";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { appUrl, env } from "@/lib/env";
import { REQUESTED_PATH_HEADER, safeRedirectPath } from "@/lib/safe-redirect";

function trustedOrigins(): string[] {
  const e = env();
  const origins = new Set<string>([appUrl(), "http://localhost:3000"]);
  if (e.BETTER_AUTH_URL) origins.add(e.BETTER_AUTH_URL.replace(/\/$/, ""));
  if (e.VERCEL_URL) origins.add(`https://${e.VERCEL_URL}`);
  if (e.VERCEL_PROJECT_PRODUCTION_URL) origins.add(`https://${e.VERCEL_PROJECT_PRODUCTION_URL}`);
  return [...origins];
}

export const auth = betterAuth({
  baseURL: env().BETTER_AUTH_URL ?? appUrl(),
  secret: env().BETTER_AUTH_SECRET,
  database: prismaAdapter(db, { provider: "postgresql" }),
  trustedOrigins: trustedOrigins(),
  // Local development only (never in production): email/password so the dashboard can be checked without Google keys.
  emailAndPassword: { enabled: process.env.ENABLE_PASSWORD_LOGIN === "1" && process.env.NODE_ENV !== "production" },
  socialProviders: {
    google: {
      clientId: env().GOOGLE_CLIENT_ID ?? "",
      clientSecret: env().GOOGLE_CLIENT_SECRET ?? "",
      prompt: "select_account",
    },
  },
  plugins: [nextCookies()], // must stay last
});

export type SessionUser = { id: string; name: string; email: string; image?: string | null };

export async function getSession() {
  return auth.api.getSession({ headers: await headers() });
}

/** For server components and actions: the signed-in user, or a redirect to sign-in (saying so if the session expired). */
export async function requireUser(redirectTo?: string): Promise<SessionUser> {
  const h = await headers();
  const session = await auth.api.getSession({ headers: h });
  if (!session) {
    const hadCookie = Boolean(getSessionCookie(h));
    // Back to the page that was asked for (the proxy passes it on), else the dashboard.
    const back = safeRedirectPath(redirectTo ?? h.get(REQUESTED_PATH_HEADER));
    redirect(`/auth/sign-in?redirectTo=${encodeURIComponent(back)}${hadCookie ? "&expired=1" : ""}`);
  }
  return session.user;
}
