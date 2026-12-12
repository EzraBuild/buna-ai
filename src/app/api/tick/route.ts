import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { runTick } from "@/lib/runtime/tick";
import { randomUUID } from "node:crypto";
import { log } from "@/lib/log";
import { runWithContext } from "@/lib/context";

export const maxDuration = 60;

function authorized(req: Request): boolean {
  const secret = env().TICK_SECRET;
  if (!secret) return false;
  const auth = req.headers.get("authorization");
  const bearer = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  return safeEqual(bearer, secret) || safeEqual(req.headers.get("x-tick-secret"), secret);
}

/** Called by cron-job.org every 5 minutes with "Authorization: Bearer <TICK_SECRET>". */
async function handle(req: Request): Promise<Response> {
  if (!authorized(req)) return Response.json({ ok: false }, { status: 401 });
  const requestId = req.headers.get("x-vercel-id") ?? randomUUID();
  return runWithContext({ requestId }, async () => {
    try {
      const summary = await runTick({ maxMs: 50_000 });
      log.info("tick.done", summary);
      return Response.json({ ok: true, ...summary }, { headers: { "x-request-id": requestId } });
    } catch (e) {
      log.error("tick.failed", { error: e });
      return Response.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500, headers: { "x-request-id": requestId } });
    }
  });
}

export const GET = handle;
export const POST = handle;
