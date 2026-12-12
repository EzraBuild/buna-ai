import { after } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { acceptUpdate } from "@/lib/jobs/queue";
import { runJobNow } from "@/lib/jobs/runner";
import { alertDeveloper } from "@/lib/alerts";
import { randomUUID } from "node:crypto";
import { db } from "@/lib/db";
import { log } from "@/lib/log";
import { annotateContext, currentContext, runWithContext } from "@/lib/context";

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
  const requestId = req.headers.get("x-vercel-id") ?? randomUUID();
  const res = await runWithContext({ requestId }, () => handle(req));
  res.headers.set("x-request-id", requestId);
  return res;
}

async function handle(req: Request): Promise<Response> {
  const started = Date.now();
  const secret = env().TELEGRAM_WEBHOOK_SECRET;
  if (!secret || !safeEqual(req.headers.get("x-telegram-bot-api-secret-token"), secret)) {
    log.warn("webhook.unauthorized");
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
    const updateId = parsed.data.update_id;
    annotateContext({ updateId });
    const { job, duplicate } = await acceptUpdate(updateId, body);
    const durationMs = Date.now() - started;
    log.info("webhook.accepted", { duplicate, durationMs });
    if (job && !duplicate) {
      after(() =>
        runWithContext({ requestId: currentContext()?.requestId, updateId }, async () => {
          // The response time for the SLO (under 1 s for 95%), recorded after the response.
          await db.processedUpdate.update({ where: { updateId: BigInt(updateId) }, data: { durationMs, ok: true } }).catch(() => {});
          try {
            await runJobNow(job.id);
          } catch (e) {
            log.error("webhook.run_failed", { error: e, note: "the tick will retry" });
          }
        }),
      );
    }
    return Response.json({ ok: true, duplicate });
  } catch (e) {
    // Storing failed (database down): 500 makes Telegram retry, so the update isn't lost.
    log.error("webhook.store_failed", { error: e, durationMs: Date.now() - started });
    await alertDeveloper({ kind: "webhook_error", message: e instanceof Error ? e.message : String(e), dedupeKey: `webhook-error:${new Date().toISOString().slice(0, 13)}` }).catch(() => {});
    return Response.json({ ok: false }, { status: 500 });
  }
}
