import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { safeEqual } from "@/lib/crypto";
import { jobMetrics, sloReport } from "@/lib/metrics";

export const dynamic = "force-dynamic";

const MIN = 60_000;

/**
 * Health for uptime monitors and the developer (docs/ENGINEERING.md "Observability").
 * - Anyone: { status } with 200 when the database answers (ok, or degraded when the scheduler is
 *   late or work is stuck), 503 when it doesn't.
 * - With "Authorization: Bearer <TICK_SECRET>": the checks, open circuit breakers, job metrics
 *   for the last 24 hours and the SLOs.
 */
export async function GET(req: Request): Promise<Response> {
  const now = new Date();
  const started = Date.now();
  let dbOk = true;
  try {
    await Promise.race([db.$queryRaw`SELECT 1`, new Promise((_, reject) => setTimeout(() => reject(new Error("database timeout")), 3_000))]);
  } catch {
    dbOk = false;
  }
  const dbMs = Date.now() - started;
  if (!dbOk) return Response.json({ status: "down", checks: { database: { ok: false } } }, { status: 503, headers: { "cache-control": "no-store" } });

  const [tick, overdue, stuck, failed24h, openBreakers, uncertain24h] = await Promise.all([
    db.heartbeat.findUnique({ where: { name: "tick" } }),
    db.job.count({ where: { status: "PENDING", runAt: { lt: new Date(now.getTime() - 15 * MIN) } } }),
    db.job.count({ where: { status: "RUNNING", lockedUntil: { lt: now } } }),
    db.job.count({ where: { status: "FAILED", finishedAt: { gte: new Date(now.getTime() - 24 * 60 * MIN) } } }),
    db.circuitBreaker.findMany({ where: { openUntil: { gt: now } }, select: { name: true, openUntil: true, failures: true } }),
    db.outboxMessage.count({ where: { status: "UNCERTAIN", createdAt: { gte: new Date(now.getTime() - 24 * 60 * MIN) } } }),
  ]);
  const tickAgeMin = tick ? Math.floor((now.getTime() - tick.at.getTime()) / MIN) : null;
  const problems = [
    ...(tickAgeMin === null ? ["the scheduler has never run"] : tickAgeMin > 15 ? [`the last tick was ${tickAgeMin} minutes ago`] : []),
    ...(overdue ? [`${overdue} job(s) overdue by more than 15 minutes`] : []),
    ...(stuck ? [`${stuck} job(s) past their lease`] : []),
    ...openBreakers.map((b) => `${b.name} circuit is open`),
  ];
  const status = problems.length ? "degraded" : "ok";

  const secret = env().TICK_SECRET;
  const auth = req.headers.get("authorization");
  const detailed = Boolean(secret) && safeEqual(auth?.startsWith("Bearer ") ? auth.slice(7) : null, secret);
  if (!detailed) return Response.json({ status, time: now.toISOString() }, { headers: { "cache-control": "no-store" } });

  return Response.json(
    {
      status,
      time: now.toISOString(),
      problems,
      checks: {
        database: { ok: true, ms: dbMs },
        scheduler: { lastTick: tick?.at.toISOString() ?? null, ageMinutes: tickAgeMin },
        queue: { overdue, stuck, deadLetters24h: failed24h },
        outbox: { uncertain24h },
        breakers: openBreakers,
      },
      jobs24h: await jobMetrics(new Date(now.getTime() - 24 * 60 * MIN)),
      slos: await sloReport(now),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
