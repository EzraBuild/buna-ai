import { z } from "zod";

/**
 * Environment access. Each integration checks its own keys when it is used,
 * so the app builds and the parts that don't need a key keep working.
 * A missing key raises a MissingConfigError with the variable name, never a silent no-op.
 */
export class MissingConfigError extends Error {
  constructor(public readonly variable: string, public readonly feature: string) {
    super(`${feature} needs ${variable}. Add it to .env.local (see .env.example).`);
    this.name = "MissingConfigError";
  }
}

const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const schema = z.object({
  APP_URL: optional,
  BETTER_AUTH_URL: optional,
  BETTER_AUTH_SECRET: optional,
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
  DEMO_OWNER_EMAILS: optional,
  DATABASE_URL: optional,
  GEMINI_API_KEY: optional,
  GEMINI_MODEL: optional,
  BUNA_DAILY_TOKEN_BUDGET: optional,
  GEMINI_FALLBACK_MODEL: optional,
  TELEGRAM_BOT_TOKEN: optional,
  TELEGRAM_BOT_USERNAME: optional,
  TELEGRAM_WEBHOOK_SECRET: optional,
  DEV_ALERT_CHAT_ID: optional,
  TICK_SECRET: optional,
  TOKEN_ENCRYPTION_KEY: optional,
  TOKEN_ENCRYPTION_KEY_VERSION: optional,
  TOKEN_ENCRYPTION_PREVIOUS_KEYS: optional,
  META_APP_ID: optional,
  META_APP_SECRET: optional,
  META_GRAPH_VERSION: optional,
  TIKTOK_CLIENT_KEY: optional,
  TIKTOK_CLIENT_SECRET: optional,
  VERCEL_URL: optional,
  VERCEL_PROJECT_PRODUCTION_URL: optional,
});

export type Env = z.infer<typeof schema>;

export function env(): Env {
  return schema.parse(process.env);
}

export function requireEnv<K extends keyof Env>(key: K, feature: string): string {
  const value = env()[key];
  if (!value) throw new MissingConfigError(String(key), feature);
  return value;
}

/** Public base URL, without a trailing slash. */
export function appUrl(): string {
  const e = env();
  const url =
    e.APP_URL ??
    (e.VERCEL_PROJECT_PRODUCTION_URL ? `https://${e.VERCEL_PROJECT_PRODUCTION_URL}` : undefined) ??
    (e.VERCEL_URL ? `https://${e.VERCEL_URL}` : undefined) ??
    "http://localhost:3000";
  return url.replace(/\/$/, "");
}

export const models = {
  primary: () => env().GEMINI_MODEL ?? "gemini-3.8-flash",
  fallback: () => env().GEMINI_FALLBACK_MODEL ?? "gemini-3.5-flash-lite",
};

export function hasKey(key: keyof Env): boolean {
  return Boolean(env()[key]);
}

/**
 * Startup validation (instrumentation.ts): every problem is listed by variable name. In production
 * the server refuses to start with any of them; in development they are printed as warnings.
 */
export function envProblems(source: Record<string, string | undefined> = process.env, production = source.NODE_ENV === "production"): string[] {
  const e = schema.parse(source);
  const problems: string[] = [];
  const both = (a: keyof Env, b: keyof Env) => {
    if (Boolean(e[a]) !== Boolean(e[b])) problems.push(`${a} and ${b} must be set together.`);
  };
  if (!e.DATABASE_URL) problems.push("DATABASE_URL is missing.");
  else if (!/^postgres(ql)?:\/\//.test(e.DATABASE_URL)) problems.push("DATABASE_URL must be a postgres:// URL.");
  if (production && (!e.BETTER_AUTH_SECRET || e.BETTER_AUTH_SECRET.length < 32)) problems.push("BETTER_AUTH_SECRET must be at least 32 characters.");
  if (production && !e.TICK_SECRET) problems.push("TICK_SECRET is missing: the scheduler endpoint would refuse every call.");
  if (e.TICK_SECRET && e.TICK_SECRET.length < 16) problems.push("TICK_SECRET must be at least 16 characters.");
  if (e.TELEGRAM_BOT_TOKEN && !e.TELEGRAM_WEBHOOK_SECRET) problems.push("TELEGRAM_WEBHOOK_SECRET is required when TELEGRAM_BOT_TOKEN is set.");
  if (e.TELEGRAM_WEBHOOK_SECRET && !/^[A-Za-z0-9_-]{16,256}$/.test(e.TELEGRAM_WEBHOOK_SECRET)) problems.push("TELEGRAM_WEBHOOK_SECRET must be 16–256 characters of A–Z, a–z, 0–9, _ or -.");
  if (e.TOKEN_ENCRYPTION_KEY && Buffer.from(e.TOKEN_ENCRYPTION_KEY, "base64").length !== 32) problems.push("TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded.");
  if ((e.META_APP_ID || e.TIKTOK_CLIENT_KEY) && !e.TOKEN_ENCRYPTION_KEY) problems.push("TOKEN_ENCRYPTION_KEY is required to store Meta or TikTok tokens.");
  if (e.TOKEN_ENCRYPTION_KEY_VERSION && !/^[1-9]\d*$/.test(e.TOKEN_ENCRYPTION_KEY_VERSION)) problems.push("TOKEN_ENCRYPTION_KEY_VERSION must be a whole number from 1.");
  if (e.BUNA_DAILY_TOKEN_BUDGET && !/^[1-9]\d*$/.test(e.BUNA_DAILY_TOKEN_BUDGET)) problems.push("BUNA_DAILY_TOKEN_BUDGET must be a whole number of tokens.");
  both("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
  both("META_APP_ID", "META_APP_SECRET");
  both("TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET");
  if (production) {
    const url = e.APP_URL ?? (e.VERCEL_PROJECT_PRODUCTION_URL ? `https://${e.VERCEL_PROJECT_PRODUCTION_URL}` : undefined);
    if (!url || !url.startsWith("https://")) problems.push("APP_URL must be the public https:// address in production.");
    for (const flag of ["TELEGRAM_SANDBOX", "PLATFORM_SANDBOX"]) if (source[flag] === "1") problems.push(`${flag}=1 is for local development only.`);
    if (source.BUNA_AI_MODE === "scripted" && e.GEMINI_API_KEY) problems.push("BUNA_AI_MODE=scripted is for local development only.");
  }
  return problems;
}

export function validateEnvAtStartup(): void {
  const problems = envProblems();
  if (problems.length === 0) return;
  const text = `Buna configuration problems:\n${problems.map((p) => `  - ${p}`).join("\n")}\nSee .env.example.`;
  if (process.env.NODE_ENV === "production") throw new Error(text);
  console.warn(text);
}
