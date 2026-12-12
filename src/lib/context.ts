import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Per-request / per-job context, carried through async calls without passing it around.
 * - Correlation ids for structured logs (request, job, update, business, goal, plan version).
 * - Send counters, so every message a job sends gets a deterministic outbox key and a retry of
 *   the job returns the stored message instead of sending it again.
 */
export type RunContext = {
  requestId?: string;
  jobId?: string;
  jobType?: string;
  updateId?: number;
  businessId?: string | null;
  goalId?: string | null;
  planVersion?: number | null;
  /** How many times each (chat, text) was sent in this execution: the n-th identical send gets its own key. */
  sends?: Map<string, number>;
  /** Jobs queued during this execution that are due now: runJobNow runs them straight after, not at the next tick. */
  followUps?: string[];
};

const storage = new AsyncLocalStorage<RunContext>();

export function runWithContext<T>(ctx: RunContext, fn: () => Promise<T>): Promise<T> {
  const parent = storage.getStore();
  return storage.run({ ...parent, ...ctx, sends: ctx.sends ?? (ctx.jobId ? new Map() : parent?.sends) }, fn);
}

export function currentContext(): RunContext | undefined {
  return storage.getStore();
}

/** Add fields (goal, plan version) to the current context for the rest of this execution. */
export function annotateContext(fields: Partial<Pick<RunContext, "businessId" | "goalId" | "planVersion" | "updateId">>): void {
  const store = storage.getStore();
  if (store) Object.assign(store, Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined && v !== null)));
}
