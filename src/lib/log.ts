import { currentContext } from "@/lib/context";

/**
 * Structured logs (docs/ENGINEERING.md "Observability"): one JSON object per line, so Vercel's log
 * search can filter by any field. Every line carries the correlation ids of the request or job it
 * belongs to (requestId, jobId, jobType, updateId, businessId, goalId, planVersion), taken from the
 * async context. Fields whose names look like secrets are redacted.
 */
export type Level = "debug" | "info" | "warn" | "error";
export type LogLine = { ts: string; level: Level; event: string; msg?: string } & Record<string, unknown>;

type Sink = (line: LogLine) => void;

const defaultSink: Sink = (line) => {
  const text = JSON.stringify(line);
  if (line.level === "error") console.error(text);
  else if (line.level === "warn") console.warn(text);
  else console.log(text);
};

let sink: Sink = defaultSink;

/** Tests capture lines instead of printing them. */
export function setLogSink(s: Sink | null): void {
  sink = s ?? defaultSink;
}

const SECRET_KEY = /token|secret|password|authorization|cookie|api[-_]?key|accessTokenEnc|refreshTokenEnc/i;

function clean(value: unknown, depth = 0): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message.slice(0, 2000), stack: value.stack?.split("\n").slice(0, 6).join("\n"), ...(value.cause ? { cause: clean(value.cause, depth + 1) } : {}) };
  }
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return depth > 4 ? "[…]" : value.slice(0, 50).map((v) => clean(v, depth + 1));
  if (value && typeof value === "object") {
    if (depth > 4) return "{…}";
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET_KEY.test(k) ? "[redacted]" : clean(v, depth + 1)]));
  }
  if (typeof value === "string" && value.length > 4000) return `${value.slice(0, 4000)}…`;
  return value;
}

function write(level: Level, event: string, fields: Record<string, unknown> = {}): void {
  const ctx = currentContext();
  const correlation = ctx
    ? Object.fromEntries(
        Object.entries({ requestId: ctx.requestId, jobId: ctx.jobId, jobType: ctx.jobType, updateId: ctx.updateId, businessId: ctx.businessId, goalId: ctx.goalId, planVersion: ctx.planVersion }).filter(([, v]) => v !== undefined && v !== null),
      )
    : {};
  const line = { ts: new Date().toISOString(), level, event, ...correlation, ...(clean(fields) as Record<string, unknown>) } as LogLine;
  try {
    sink(line);
  } catch {
    // Logging never breaks the work it describes.
  }
}

export const log = {
  debug: (event: string, fields?: Record<string, unknown>) => (process.env.LOG_LEVEL === "debug" ? write("debug", event, fields) : undefined),
  info: (event: string, fields?: Record<string, unknown>) => write("info", event, fields),
  warn: (event: string, fields?: Record<string, unknown>) => write("warn", event, fields),
  error: (event: string, fields?: Record<string, unknown>) => write("error", event, fields),
};
