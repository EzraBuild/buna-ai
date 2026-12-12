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
  GEMINI_FALLBACK_MODEL: optional,
  TELEGRAM_BOT_TOKEN: optional,
  TELEGRAM_BOT_USERNAME: optional,
  TELEGRAM_WEBHOOK_SECRET: optional,
  DEV_ALERT_CHAT_ID: optional,
  TICK_SECRET: optional,
  TOKEN_ENCRYPTION_KEY: optional,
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
