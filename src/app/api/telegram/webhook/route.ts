import { after } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { acceptUpdate } from "@/lib/jobs/queue";
import { runJobNow } from "@/lib/jobs/runner";
import { alertDeveloper } from "@/lib/alerts";

export const maxDuration = 60;

const minimalUpdate = z.looseObject({ update_id: z.number() });

/**
 * Every button tap, customer message and staff code arrives here.
 * 1. The secret-token header must match, or 401.
 * 2. The update_id goes into processed_updates and the update into the job queue, in one
 *    transaction. A retried delivery finds its row and is acknowledged without any work.
 * 3. We answer 200 at once and process the job right after the response (the tick is the safety net),
 *    because Telegram retries anything that isn't a 2xx.
 */
export async function POST(req: Request): Promise<Response> {
  const secret = env().TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !safeEqual(req.headers.get("x-telegram-bot-api-secret-token"), secret)) {
    return Response.json({ ok: false }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  const parsed = minimalUpdate.safeParse(body);
  if (!parsed.success) return Response.json({ ok: true, ignored: true });

  try {
    const { job, duplicate } = await acceptUpdate(parsed.data.update_id, body);
    if (job && !duplicate) {
      after(async () => {
        try {
          await runJobNow(job.id);
        } catch (e) {
          console.error("[webhook] immediate run failed; the tick will retry", e);
        }
      });
    }
    return Response.json({ ok: true, duplicate });
  } catch (e) {
    // Storing failed (database down): 500 makes Telegram retry, so the update isn't lost.
    await alertDeveloper({ kind: "webhook_error", message: e instanceof Error ? e.message : String(e), dedupeKey: `webhook-error:${new Date().toISOString().slice(0, 13)}` }).catch(() => {});
    return Response.json({ ok: false }, { status: 500 });
  }
}
