import { generateText, Output, APICallError, NoObjectGeneratedError, RetryError, type LanguageModel } from "ai";
import { createGoogle } from "@ai-sdk/google";
import type { z } from "zod";
import { db } from "@/lib/db";
import { env, models, MissingConfigError } from "@/lib/env";
import { DeferError, RetryableError } from "@/lib/jobs/queue";
import { alertDeveloper } from "@/lib/alerts";
import { Prisma } from "@/generated/prisma/client";

/**
 * Every agent call goes through runAgent:
 * - one traced AgentRun with its steps (prompt version, inputs, output, tokens, time),
 * - structured output validated with Zod (the SDK validates; a mismatch is retried once),
 * - the free-tier limit falls back to the smaller model, then the job waits for the next tick.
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
};

export type RunAgentResult<T> = { output: T; runId: string; model: string };

function isQuotaOrOverload(e: unknown): boolean {
  const err = RetryError.isInstance(e) ? e.lastError : e;
  if (APICallError.isInstance(err)) return err.statusCode === 429 || err.statusCode === 503 || err.statusCode === 500;
  return false;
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
  const run = await db.agentRun.create({
    data: {
      businessId: input.businessId ?? null,
      goalId: input.goalId ?? null,
      planId: input.planId ?? null,
      planVersion: input.planVersion ?? null,
      agent: input.agent,
      purpose: input.purpose,
      promptVersion: input.promptVersion,
      model: override ? `scripted:${primary}` : aiMode() === "offline" ? "offline-scripted" : primary,
      input: { inputs: input.inputs ?? null, files: input.files?.map((f) => f.mediaType) ?? [] } as Prisma.InputJsonValue,
    },
  });
  let stepIdx = 0;
  const step = (kind: string, name: string, data: unknown) =>
    db.agentStep.create({ data: { runId: run.id, idx: stepIdx++, kind, name, data: (data ?? null) as Prisma.InputJsonValue } });

  await step("prompt", input.promptVersion, { system: input.system, prompt: input.prompt });

  const content: ({ type: "text"; text: string } | { type: "file"; data: Uint8Array; mediaType: string })[] = [
    { type: "text", text: input.prompt },
    ...(input.files ?? []).map((f) => ({ type: "file" as const, data: f.data, mediaType: f.mediaType })),
  ];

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
        temperature: input.temperature ?? 0.4,
        maxRetries: 1,
      });
    } finally {
      release();
    }
  };

  let modelUsed = primary;
  try {
    let result;
    try {
      result = await attempt(primary);
    } catch (e) {
      if (isQuotaOrOverload(e)) {
        await step("model_call", "fallback", { reason: String(e), to: models.fallback() });
        modelUsed = models.fallback();
        result = await attempt(modelUsed);
      } else if (NoObjectGeneratedError.isInstance(e)) {
        await step("validation", "schema_mismatch_retry", { error: String(e.cause ?? e.message), text: e.text?.slice(0, 2000) });
        result = await attempt(primary, `Your previous answer did not match the required JSON schema: ${String(e.cause ?? e.message).slice(0, 500)}. Answer again with valid JSON only.`);
      } else {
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
        model: override ? `scripted:${modelUsed}` : aiMode() === "offline" ? "offline-scripted" : modelUsed,
        output: output as Prisma.InputJsonValue,
        inputTokens: usage?.inputTokens ?? null,
        outputTokens: usage?.outputTokens ?? null,
        durationMs: Date.now() - started,
      },
    });
    return { output, runId: run.id, model: modelUsed };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await step("error", e instanceof Error ? e.name : "error", { message: message.slice(0, 2000) }).catch(() => {});
    await db.agentRun
      .update({ where: { id: run.id }, data: { status: "ERROR", error: message.slice(0, 2000), durationMs: Date.now() - started } })
      .catch(() => {});
    if (e instanceof MissingConfigError) {
      await alertDeveloper({ kind: "missing_config", message: e.message, dedupeKey: `missing:${e.variable}` });
      throw new DeferError(e.message, 30 * 60_000);
    }
    if (isQuotaOrOverload(e)) throw new DeferError(`Gemini is busy or the free limit is reached: ${message}`, 5 * 60_000);
    if (NoObjectGeneratedError.isInstance(e)) throw new RetryableError(`Model output failed validation: ${message}`);
    throw e;
  }
}
