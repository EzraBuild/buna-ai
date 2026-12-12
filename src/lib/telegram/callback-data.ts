import { z } from "zod";

/**
 * Every inline button Buna sends carries short, typed callback data ("ap:<approvalId>:approve").
 * Callback data comes from the client and is untrusted: it is validated here before anything
 * reads it. Telegram limits it to 64 bytes.
 */
export const CALLBACK_KINDS = ["ap", "post", "bk", "rv", "hr", "lvl", "kit", "mi", "plan", "goal", "gr", "consent", "del", "rate", "rsvp"] as const;
export type CallbackKind = (typeof CALLBACK_KINDS)[number];

const segment = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);

export const callbackDataSchema = z
  .string()
  .max(64)
  .transform((s) => s.split(":"))
  .pipe(z.tuple([z.enum(CALLBACK_KINDS)], segment).refine((parts) => parts.length >= 2 && parts.length <= 4, "one to three arguments"));

export type CallbackData = { kind: CallbackKind; args: string[]; raw: string };

export function parseCallbackData(raw: unknown): CallbackData | null {
  if (typeof raw !== "string" || Buffer.byteLength(raw, "utf8") > 64) return null;
  const r = callbackDataSchema.safeParse(raw);
  if (!r.success) return null;
  const [kind, ...args] = r.data;
  return { kind, args, raw };
}
