import type { JobHandler } from "@/lib/jobs/runner";

/**
 * Job type -> handler. Loaded lazily so a tick only imports what it runs.
 * Every handler must be idempotent: a job can run again after a crash.
 */
type Loader = () => Promise<JobHandler>;

export const HANDLERS: Record<string, Loader> = {
  // Telegram
  "telegram.update": async () => (await import("@/lib/telegram/jobs")).jobTelegramUpdate,
  "owner.message": async () => (await import("@/lib/telegram/jobs")).jobOwnerMessage,
  "owner.voice": async () => (await import("@/lib/telegram/jobs")).jobOwnerVoice,
  "owner.callback": async () => (await import("@/lib/telegram/jobs")).jobOwnerCallback,
  "menu.import": async () => (await import("@/lib/telegram/jobs")).jobMenuImport,
  "customer.message": async () => (await import("@/lib/telegram/jobs")).jobCustomerMessage,
  // Manager and runtime
  "manager.plan": async () => (await import("@/lib/agents/manager/jobs")).jobManagerPlan,
  "manager.replan": async () => (await import("@/lib/agents/manager/jobs")).jobManagerReplan,
  "approval.execute": async () => (await import("@/lib/agents/manager/jobs")).jobApprovalExecute,
  "task.run": async () => (await import("@/lib/runtime/executor")).jobRunTask,
  // Content
  "post.publish": async () => (await import("@/lib/content/publish")).jobPublishPost,
  "post.regenerate": async () => (await import("@/lib/content/publish")).jobRegeneratePost,
  // Analyst, brief, review
  "analyst.daily": async () => (await import("@/lib/agents/analyst")).jobAnalystDaily,
  "analyst.weekly": async () => (await import("@/lib/agents/analyst")).jobAnalystWeekly,
  "brief.send": async () => (await import("@/lib/agents/brief")).jobBriefSend,
  "goal.review": async () => (await import("@/lib/agents/review")).jobGoalReview,
  // Scout
  "scout.daily": async () => (await import("@/lib/agents/scout")).jobScoutDaily,
  "scout.competitors": async () => (await import("@/lib/agents/scout")).jobScoutCompetitors,
  // Retention
  "retention.daily": async () => (await import("@/lib/retention/daily")).jobRetentionDaily,
  "customer.askRating": async () => (await import("@/lib/retention/feedback")).jobAskRating,
  "customer.rated": async () => (await import("@/lib/retention/feedback")).jobRated,
  "customer.rewardUnlocked": async () => (await import("@/lib/retention/feedback")).jobRewardUnlocked,
};

export function registerHandler(type: string, loader: Loader): void {
  HANDLERS[type] = loader;
}
