import { z } from "zod";
import { offerSpecSchema, offerWindowSchema } from "@/lib/attribution/offers";

/**
 * The Manager's plan is typed data. This schema is what Gemini fills (structured output);
 * the validator (validator.ts) then checks it against the goal, the menu and the budget.
 * There is deliberately no "tier" field: risk tiers come from the capability, in code.
 */

export const PLATFORMS = ["FACEBOOK", "INSTAGRAM", "TIKTOK", "TELEGRAM"] as const;
export const AGENTS = ["manager", "scout", "copywriter", "designer", "concierge", "analyst"] as const;
export const PLAN_CAPABILITIES = [
  "create_offer",
  "draft_post",
  "filming_brief",
  "scan_calendar",
  "check_weather",
  "watch_competitors",
  "weekly_report",
  "broadcast_offer",
  "enable_winback",
  "create_event",
] as const;
export const POST_TYPES = ["NEW_ITEM", "OFFER", "FASTING", "BEHIND_THE_SCENES", "EVENT", "HOLIDAY"] as const;
export const TIME_SLOTS = ["MORNING", "MIDDAY", "AFTERNOON", "EVENING"] as const;

export const platformEnum = z.enum(PLATFORMS);
export const agentEnum = z.enum(AGENTS);
export const capabilityEnum = z.enum(PLAN_CAPABILITIES);

export const taskInputsSchema = z.object({
  campaignKey: z.string().nullable().describe("Key of a campaign in this plan, e.g. c1"),
  platforms: z.array(platformEnum).nullable(),
  postType: z.enum(POST_TYPES).nullable(),
  timeSlot: z.enum(TIME_SLOTS).nullable(),
  menuItemIds: z.array(z.string()).nullable().describe("Ids from the menu in CONTEXT_JSON"),
  brief: z.string().nullable().describe("What the post or message should say, in one or two sentences"),
  language: z.enum(["en", "am"]).nullable(),
  title: z.string().nullable().describe("create_event: the event's title"),
  hour: z.number().int().nullable().describe("create_event: start hour, 24h"),
  capacity: z.number().int().nullable().describe("create_event: places"),
});

export const planTaskSchema = z.object({
  id: z.string().describe("t1, t2, ..."),
  agent: agentEnum,
  capability: capabilityEnum,
  workstream: z.string(),
  inputs: taskInputsSchema,
  dependsOn: z.array(z.string()),
  due: z.string().describe("When the task's result is needed: YYYY-MM-DDTHH:mm in Addis time. For draft_post, the publish time"),
  check: z.string().nullable().describe("How the result is checked, e.g. copy-evals"),
});

export const campaignPlanSchema = z.object({
  key: z.string().describe("c1, c2, ..."),
  name: z.string(),
  workstream: z.string(),
  offer: offerSpecSchema.nullable().describe("null for a campaign without a discount"),
  window: offerWindowSchema,
  startDate: z.string().describe("YYYY-MM-DD"),
  endDate: z.string().describe("YYYY-MM-DD"),
  budgetBirr: z.number().int().nonnegative().describe("Discount budget for this campaign, in whole birr"),
  platforms: z.array(platformEnum),
});

export const checkpointSchema = z.object({
  date: z.string().describe("YYYY-MM-DD"),
  expectedRedemptions: z.number().int().describe("Cumulative redeemed codes expected by this date"),
});

export const planSchema = z.object({
  hypothesis: z.string(),
  workstreams: z.array(z.string()),
  campaigns: z.array(campaignPlanSchema),
  tasks: z.array(planTaskSchema),
  checkpoints: z.array(checkpointSchema),
});

export type Plan = z.infer<typeof planSchema>;
export type PlanTaskInput = z.infer<typeof planTaskSchema>;
export type CampaignPlan = z.infer<typeof campaignPlanSchema>;
export type TaskInputs = z.infer<typeof taskInputsSchema>;
