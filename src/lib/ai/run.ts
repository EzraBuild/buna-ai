import { createHash } from "node:crypto";
import { generateText, Output, APICallError, NoObjectGeneratedError, RetryError, type LanguageModel } from "ai";
import { createGoogle } from "@ai-sdk/google";
import type { z } from "zod";
import { db } from "@/lib/db";
import { env, models, MissingConfigError } from "@/lib/env";
import { DeferError, PermanentError } from "@/lib/jobs/queue";
import { alertDeveloper } from "@/lib/alerts";
import { assertClosed, BREAKERS, recordFailure, recordSuccess } from "@/lib/circuit";
import { addisDayKey, addisStartOfDay, businessNow } from "@/lib/time";
import { Prisma } from "@/generated/prisma/client";
import { annotateContext, currentContext } from "@/lib/context";
import { log } from "@/lib/log";

/**
 * Every agent call goes through runAgent (docs/ENGINEERING.md "LLM safety"):
 * - one traced AgentRun with its steps (prompt version, settings, inputs, output, tokens, time),
 * - structured output validated with Zod; a mismatch is sent back once with the errors, and a
 *   second mismatch fails the job permanently (dead letter: the owner's board and a dev alert),
 * - a timeout on every model call; a timeout, 429 or 5xx falls back to the smaller model once,
 *   then the job waits (DeferError) and the provider's circuit breaker counts the failure,
 * - a daily token budget per café (on the café's clock); over it, AI work waits for tomorrow,
 * - an optional cache of validated outputs keyed by a hash of model, prompt version and inputs,
 * - fixed sampling settings for eval runs (fixModelSettings).
 */

export type AgentName = "manager" | "scout" | "copywriter" | "designer" | "concierge" | "analyst" | "judge" | "reader";

export type ModelFactory = (modelId: string) => LanguageModel;

let override: ModelFactory | null = null;

/** Tests and the simulator swap the model for a scripted one. */
export function setModelOverride(factory: ModelFactory | null): void {
  override = factory;
}

export function isModelOverridden(): boolean {
  return override !== null;
}

/** "gemini" when a key is set; "offline" (the scripted model) only when BUNA_AI_MODE=scripted and there's no key. */
export function aiMode(): "gemini" | "offline" | "missing" {
  if (env().GEMINI_API_KEY) return "gemini";
  return process.env.BUNA_AI_MODE === "scripted" ? "offline" : "missing";
}

let offlineFactory: ModelFactory | null = null;

function modelFor(id: string): LanguageModel {
  if (override) return override(id);
  const apiKey = env().GEMINI_API_KEY;
  if (!apiKey) {
    if (process.env.BUNA_AI_MODE === "scripted" && offlineFactory) return offlineFactory(id);
    throw new MissingConfigError("GEMINI_API_KEY", "Gemini");
  }
  return createGoogle({ apiKey })(id);
}

async function ensureOffline(): Promise<void> {
  if (!env().GEMINI_API_KEY && process.env.BUNA_AI_MODE === "scripted" && !offlineFactory) {
    const { scriptedModel } = await import("@/lib/ai/scripted");
    offlineFactory = (id) => scriptedModel(id);
  }
}

export type FilePart = { data: Uint8Array; mediaType: string };

export type RunAgentInput<S extends z.ZodType> = {
  agent: AgentName;
  purpose: string;
  promptVersion: string;
  system: string;
  prompt: string;
  schema: S;
  files?: FilePart[];
  businessId?: string | null;
  goalId?: string | null;
  planId?: string | null;
  planVersion?: number | null;
  /** Structured inputs recorded in the trace (the prompt is recorded too). */
  inputs?: unknown;
  temperature?: number;
  /**
   * Reuse a validated output for the same model, prompt version and inputs (24 h). For calls whose
   * answer should not vary: reading a menu, the Concierge, reviews, the eval judge. Off by default:
   * creative calls (posts, plans) should vary, and code checks may send their output back.
   */
  cache?: boolean;
  /** Per-call timeout; defaults to MODEL_TIMEOUT_MS (longer with files). */
  timeoutMs?: number;
};

export type RunAgentResult<T> = { output: T; runId: string; model: string; cached: boolean };

export const MODEL_TIMEOUT_MS = 45_000;
export const MODEL_TIMEOUT_WITH_FILES_MS = 90_000;
/** A model answer is sent back with its validation errors once; the second miss fails visibly. */
export const MAX_SCHEMA_TRIES = 2;
const CACHE_TTL_MS = 24 * 3_600_000;

export type ModelSettings = { temperature?: number; seed?: number };
/** The settings eval runs use, so scores are comparable between runs. */
export const EVAL_SETTINGS: ModelSettings = { temperature: 0, seed: 42 };
let fixedSettings: ModelSettings | null = null;
export function fixModelSettings(settings: ModelSettings | null): void {
  fixedSettings = settings;
}

export function dailyTokenBudget(): number {
  const v = Number(process.env.BUNA_DAILY_TOKEN_BUDGET ?? "");
  return Number.isInteger(v) && v > 0 ? v : 400_000;
}

/** The café used today's model budget: AI work waits for tomorrow (its clock). */
export class TokenBudgetError extends DeferError {
  constructor(used: number, budget: number, delayMs: number) {
    super(`Today's AI budget for this café is used up (${used.toLocaleString("en")} of ${budget.toLocaleString("en")} tokens). AI work continues tomorrow.`, delayMs);
    this.name = "TokenBudgetError";
  }
}

/** The model's answer didn't match the schema twice. Permanent: the job dead-letters visibly. */
export class ModelOutputError extends PermanentError {
  constructor(agent: string, purpose: string, detail: string) {
    super(`The ${agent} model's answer (${purpose}) didn't match the required format after ${MAX_SCHEMA_TRIES} tries: ${detail.slice(0, 300)}`);
    this.name = "ModelOutputError";
  }
}

/** Timeouts, rate limits and server errors: worth the fallback model, then waiting. */
function isTransient(e: unknown): boolean {
  const err = RetryError.isInstance(e) ? e.lastError : e;
  if (APICallError.isInstance(err)) return err.statusCode === 429 || (err.statusCode !== undefined && err.statusCode >= 500);
  const name = err instanceof Error ? err.name : "";
  return name === "TimeoutError" || name === "AbortError";
}

function providerBreaker(): string {
  return override ? "model:override" : `model:${aiMode()}`;
}

async function usageDay(businessId: string): Promise<{ day: string; msToNextDay: number }> {
  const b = await db.business.findUnique({ where: { id: businessId }, select: { clockOffsetMinutes: true } });
  const now = businessNow({ clockOffsetMinutes: b?.clockOffsetMinutes ?? 0 });
  const next = addisStartOfDay(now).getTime() + 24 * 3_600_000;
  return { day: addisDayKey(now), msToNextDay: Math.max(60_000, next - now.getTime()) };
}

/** Throws TokenBudgetError when the café's tokens today reach the budget (checked before each call). */
async function assertBudget(businessId: string): Promise<string> {
  const { day, msToNextDay } = await usageDay(businessId);
  const u = await db.llmUsage.findUnique({ where: { businessId_day: { businessId, day } } });
  const used = (u?.inputTokens ?? 0) + (u?.outputTokens ?? 0);
  const budget = dailyTokenBudget();
  if (used >= budget) {
    await db.boardItem
      .create({ data: { businessId, fromAgent: "runtime", kind: "TASK_FAILED", title: "AI work paused until tomorrow", body: `Buna used today's model budget (${used.toLocaleString("en")} tokens). Posts and replies that need the model continue tomorrow. Redemptions, codes and scheduled posts keep working.`, dedupeKey: `llm-budget:${day}` } })
      .catch(() => {});
    await alertDeveloper({ kind: "llm_budget", severity: "warning", businessId, message: `Café ${businessId} reached its daily token budget (${used}/${budget}) on ${day}.`, dedupeKey: `llm-budget:${businessId}:${day}` });
    throw new TokenBudgetError(used, budget, msToNextDay);
  }
  return day;
}

async function recordUsage(businessId: string, day: string, inputTokens: number, outputTokens: number): Promise<void> {
  await db.$executeRaw`
    INSERT INTO llm_usage ("businessId", day, "inputTokens", "outputTokens", calls, "updatedAt")
    VALUES (${businessId}, ${day}, ${inputTokens}, ${outputTokens}, 1, now())
    ON CONFLICT ("businessId", day) DO UPDATE SET
      "inputTokens" = llm_usage."inputTokens" + EXCLUDED."inputTokens",
      "outputTokens" = llm_usage."outputTokens" + EXCLUDED."outputTokens",
      calls = llm_usage.calls + 1,
      "updatedAt" = now()`;
}

/** Drop a cached output that later checks refused, so a retry asks the model again. */
export async function rejectCachedOutput(runId: string): Promise<void> {
  await db.llmCache.deleteMany({ where: { runId } });
}

function cacheKeyFor(input: RunAgentInput<z.ZodType>, modelLabel: string, settings: ModelSettings): string {
  const files = (input.files ?? []).map((f) => createHash("sha256").update(f.data).digest("hex"));
  return createHash("sha256")
    .update(JSON.stringify([modelLabel, input.businessId ?? null, input.agent, input.purpose, input.promptVersion, input.system, input.prompt, files, settings]))
    .digest("hex");
}

// One process-wide limiter so concurrent jobs don't burst the free tier.
let active = 0;
const waiters: (() => void)[] = [];
const MAX_CONCURRENT = 2;
async function acquire(): Promise<() => void> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((resolve) => waiters.push(resolve));
  active++;
  return () => {
    active--;
    waiters.shift()?.();
  };
}

export async function runAgent<S extends z.ZodType>(input: RunAgentInput<S>): Promise<RunAgentResult<z.infer<S>>> {
  const started = Date.now();
  await ensureOffline();
  const primary = models.primary();
  const label = (modelId: string) => (override ? `scripted:${modelId}` : aiMode() === "offline" ? "offline-scripted" : modelId);
  const settings: ModelSettings = fixedSettings ?? { temperature: input.temperature ?? 0.4 };

  // Refuse before spending anything: the provider's breaker, then the café's budget.
  const breaker = providerBreaker();
  await assertClosed(breaker);
  const day = input.businessId ? await assertBudget(input.businessId) : null;

  const cacheKey = input.cache ? cacheKeyFor(input as RunAgentInput<z.ZodType>, label(primary), settings) : null;
  if (input.goalId || input.planVersion) annotateContext({ goalId: input.goalId ?? undefined, planVersion: input.planVersion ?? undefined });
  const ctx = currentContext();
  const run = await db.agentRun.create({
    data: {
      jobId: ctx?.jobId ?? null,
      requestId: ctx?.requestId ?? null,
      businessId: input.businessId ?? null,
      goalId: input.goalId ?? null,
      planId: input.planId ?? null,
      planVersion: input.planVersion ?? null,
      agent: input.agent,
      purpose: input.purpose,
      promptVersion: input.promptVersion,
      model: label(primary),
      input: { inputs: input.inputs ?? null, files: input.files?.map((f) => f.mediaType) ?? [], settings, cacheKey } as Prisma.InputJsonValue,
    },
  });
  let stepIdx = 0;
  const step = (kind: string, name: string, data: unknown) =>
    db.agentStep.create({ data: { runId: run.id, idx: stepIdx++, kind, name, data: (data ?? null) as Prisma.InputJsonValue } });

  await step("prompt", input.promptVersion, { system: input.system, prompt: input.prompt });

  if (cacheKey) {
    const hit = await db.llmCache.findUnique({ where: { key: cacheKey } });
    const parsed = hit && hit.expiresAt > new Date() ? input.schema.safeParse(hit.output) : null;
    if (hit && parsed?.success) {
      await step("output", "cache_hit", { from: hit.runId });
      await db.agentRun.update({ where: { id: run.id }, data: { status: "OK", model: `cache:${hit.model}`, output: hit.output as Prisma.InputJsonValue, inputTokens: 0, outputTokens: 0, durationMs: Date.now() - started } });
      return { output: parsed.data as z.infer<S>, runId: run.id, model: hit.model, cached: true };
    }
  }

  const content: ({ type: "text"; text: string } | { type: "file"; data: Uint8Array; mediaType: string })[] = [
    { type: "text", text: input.prompt },
    ...(input.files ?? []).map((f) => ({ type: "file" as const, data: f.data, mediaType: f.mediaType })),
  ];
  const timeoutMs = input.timeoutMs ?? (input.files?.length ? MODEL_TIMEOUT_WITH_FILES_MS : MODEL_TIMEOUT_MS);

  const attempt = async (modelId: string, extra?: string) => {
    const release = await acquire();
    try {
      return await generateText({
        model: modelFor(modelId),
        system: input.system,
        messages: [
          {
            role: "user",
            content: extra ? [...content, { type: "text" as const, text: extra }] : content,
          },
        ],
        output: Output.object({ schema: input.schema }),
        temperature: settings.temperature,
        ...(settings.seed !== undefined ? { seed: settings.seed } : {}),
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(timeoutMs),
      });
    } finally {
      release();
    }
  };

  let modelUsed = primary;
  let fellBack = false;
  let schemaMisses = 0;
  let feedback: string | undefined;
  try {
    let result: Awaited<ReturnType<typeof attempt>>;
    for (;;) {
      try {
        result = await attempt(modelUsed, feedback);
        break;
      } catch (e) {
        if (NoObjectGeneratedError.isInstance(e)) {
          schemaMisses++;
          const detail = String(e.cause ?? e.message).slice(0, 500);
          await step("validation", schemaMisses >= MAX_SCHEMA_TRIES ? "schema_mismatch_final" : "schema_mismatch_retry", { error: detail, text: e.text?.slice(0, 2000) });
          if (schemaMisses >= MAX_SCHEMA_TRIES) throw new ModelOutputError(input.agent, input.purpose, detail);
          feedback = `Your previous answer did not match the required JSON schema: ${detail}. Answer again with valid JSON only.`;
          continue;
        }
        if (isTransient(e) && !fellBack) {
          fellBack = true;
          await step("model_call", "fallback", { reason: String(e).slice(0, 500), to: models.fallback() });
          modelUsed = models.fallback();
          continue;
        }
        throw e;
      }
    }
    const output = result.output as z.infer<S>;
    const usage = result.usage;
    await step("output", "validated", output);
    await db.agentRun.update({
      where: { id: run.id },
      data: {
        status: "OK",
        model: label(modelUsed),
        output: output as Prisma.InputJsonValue,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        durationMs: Date.now() - started,
      },
    });
    if (input.businessId && day) await recordUsage(input.businessId, day, usage?.inputTokens ?? 0, usage?.outputTokens ?? 0);
    await recordSuccess(breaker);
    if (cacheKey) {
      await db.llmCache.upsert({
        where: { key: cacheKey },
        create: { key: cacheKey, runId: run.id, model: label(modelUsed), output: output as Prisma.InputJsonValue, expiresAt: new Date(Date.now() + CACHE_TTL_MS) },
        update: { runId: run.id, model: label(modelUsed), output: output as Prisma.InputJsonValue, expiresAt: new Date(Date.now() + CACHE_TTL_MS) },
      });
    }
    log.info("agent.run", { runId: run.id, agent: input.agent, purpose: input.purpose, promptVersion: input.promptVersion, model: modelUsed, ms: Date.now() - started, inputTokens: usage?.inputTokens ?? null, outputTokens: usage?.outputTokens ?? null, schemaMisses, fellBack });
    return { output, runId: run.id, model: modelUsed, cached: false };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    log.warn("agent.run_failed", { runId: run.id, agent: input.agent, purpose: input.purpose, promptVersion: input.promptVersion, ms: Date.now() - started, error: e });
    await step("error", e instanceof Error ? e.name : "error", { message: message.slice(0, 2000) }).catch(() => {});
    await db.agentRun
      .update({ where: { id: run.id }, data: { status: "ERROR", error: message.slice(0, 2000), durationMs: Date.now() - started } })
      .catch(() => {});
    if (e instanceof MissingConfigError) {
      await alertDeveloper({ kind: "missing_config", message: e.message, dedupeKey: `missing:${e.variable}` });
      throw new DeferError(e.message, 30 * 60_000);
    }
    if (isTransient(e)) {
      const opened = await recordFailure(breaker, message, BREAKERS.model);
      if (opened) await alertDeveloper({ kind: "circuit_open", severity: "warning", message: `The model provider failed ${BREAKERS.model.threshold} times in a row; AI calls pause for ${BREAKERS.model.cooldownMs / 60_000} minutes. Last error: ${message.slice(0, 300)}`, dedupeKey: `circuit:${breaker}:${Math.floor(Date.now() / BREAKERS.model.cooldownMs)}` });
      throw new DeferError(`Gemini is busy, timed out or the free limit is reached: ${message}`, 5 * 60_000);
    }
    throw e;
  }
}
