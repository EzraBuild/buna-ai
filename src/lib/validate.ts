import { z } from "zod";

/**
 * Shared input schemas. Every server action, API route and Telegram callback validates its input
 * with Zod before using it: server actions are public endpoints, whatever the UI sends.
 */
export const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id");
export const shortText = (max = 2000) => z.string().trim().min(1).max(max);
export const platformSchema = z.enum(["FACEBOOK", "INSTAGRAM", "TIKTOK"]);

/** Parse or throw a plain error the UI can show. */
export function parseInput<T>(schema: z.ZodType<T>, value: unknown, what = "input"): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new Error(`Invalid ${what}: ${r.error.issues[0]?.message ?? "check it and try again"}`);
  return r.data;
}
