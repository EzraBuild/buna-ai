/** The five hiring steps, shared by the server page and the client chat. */
export type StepKey = "JOB" | "WHY" | "MEASURE" | "BASELINE" | "PLAN";

export const STEPS: { key: StepKey; label: string; hint: string }[] = [
  { key: "JOB", label: "The job", hint: "What you want, in your words" },
  { key: "WHY", label: "The why", hint: "Why it matters, what's off limits" },
  { key: "MEASURE", label: "The measure", hint: "Target, deadline, budget" },
  { key: "BASELINE", label: "The baseline", hint: "Where you are today" },
  { key: "PLAN", label: "The plan", hint: "Buna's plan, your approval" },
];
