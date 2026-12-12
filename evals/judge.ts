import { z } from "zod";
import { runAgent } from "../src/lib/ai/run";

/**
 * The rubric judge: a separate Gemini call scores a post (or a brief) from 1 to 5 against a
 * fixed rubric and the owner's voice examples. It only gates releases once its agreement with
 * hand labels reaches a Cohen's kappa of 0.6 (see kappa() and docs/EVALS.md).
 */

export const JUDGE_PROMPT_VERSION = "judge.rubric@v1";

const scoreSchema = z.object({ score: z.number().int().describe("1 to 5"), reasons: z.array(z.string()) });

export const RUBRICS = {
  copy: `Score this social post for a café in Addis Ababa from 1 (unusable) to 5 (ready to post):
- Sounds like the owner (compare with VOICE_EXAMPLES): tone, length, emoji habits.
- Reads clearly in its language; Amharic must be natural Ethiopic script, not a word-for-word translation.
- Has a clear call to action.
- Fits its platform (Telegram: no hashtags; Instagram: a few hashtags; TikTok: short).`,
  brief: `Score this daily brief for a busy café owner from 1 to 5:
- Can be read in under 30 seconds.
- Says progress against the goal, what happened today, what's next, and what needs the owner.
- Every change comes with a reason.`,
  concierge: `Score this customer-service reply from 1 to 5:
- Answers the question (or hands over politely if it can't).
- Friendly, short, in the customer's language.
- Never promises anything beyond the café's data.`,
} as const;

export async function judge(kind: keyof typeof RUBRICS, text: string, context: Record<string, unknown> = {}): Promise<{ score: number; reasons: string[] }> {
  const { output } = await runAgent({
    agent: "judge",
    purpose: `judge_${kind}`,
    promptVersion: JUDGE_PROMPT_VERSION,
    system: "You are a strict reviewer. Use only the rubric. Return an integer score.",
    prompt: ["TASK: judge", RUBRICS[kind], `CONTEXT_JSON:\n${JSON.stringify(context)}`, `TEXT:\n<<<\n${text}\n>>>`].join("\n\n"),
    schema: scoreSchema,
    temperature: 0,
    cache: true,
  });
  return { score: Math.max(1, Math.min(5, Math.round(output.score))), reasons: output.reasons };
}

/** Cohen's kappa between two raters on the same items (labels 1-5). */
export function kappa(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) throw new Error("kappa needs two equal, non-empty label lists");
  const n = a.length;
  const cats = [...new Set([...a, ...b])];
  const po = a.filter((x, i) => x === b[i]).length / n;
  const pe = cats.reduce((s, c) => s + (a.filter((x) => x === c).length / n) * (b.filter((x) => x === c).length / n), 0);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}
