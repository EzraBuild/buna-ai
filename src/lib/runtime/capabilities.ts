/**
 * Every capability Buna has, with its risk tier. The tier is set HERE, in code, and never
 * read from a model's output: a plan can't make an important action look routine.
 * (DESIGN.md "Approvals": Routine / Notable / Important.)
 */

export type TierName = "ROUTINE" | "NOTABLE" | "IMPORTANT";
export type Actor = "manager" | "scout" | "copywriter" | "designer" | "concierge" | "analyst" | "runtime" | "owner";

export type CapabilityDef = {
  name: string;
  tier: TierName;
  /** Changes something outside Buna (publishing, messaging customers, money): goes through the policy gate. */
  external: boolean;
  /** Who may invoke it. */
  actors: Actor[];
  /** May appear as a task in the Manager's plan. */
  inPlans: boolean;
  /** For plan tasks: the agent that carries it out. */
  agent?: Actor;
  /** Blocked while the owner has paused Buna. */
  blockedWhenPaused: boolean;
  description: string;
};

const def = (c: CapabilityDef) => c;

export const CAPABILITIES: Record<string, CapabilityDef> = {
  // --- In plans ---
  create_offer: def({ name: "create_offer", tier: "IMPORTANT", external: true, actors: ["manager", "runtime"], inPlans: true, agent: "manager", blockedWhenPaused: false, description: "Start a tracked offer (discount, 2-for-1 or free add-on) from a campaign in the plan. Always waits for the owner." }),
  draft_post: def({ name: "draft_post", tier: "ROUTINE", external: false, actors: ["copywriter", "runtime"], inPlans: true, agent: "copywriter", blockedWhenPaused: false, description: "Write one post for each listed platform, in English or Amharic. The Designer renders the images; the runtime schedules publishing at 'due'." }),
  filming_brief: def({ name: "filming_brief", tier: "ROUTINE", external: false, actors: ["copywriter", "runtime"], inPlans: true, agent: "copywriter", blockedWhenPaused: false, description: "Write a TikTok filming brief (hook, three shots, caption) for the owner to film." }),
  scan_calendar: def({ name: "scan_calendar", tier: "ROUTINE", external: false, actors: ["scout", "runtime"], inPlans: true, agent: "scout", blockedWhenPaused: false, description: "Flag holidays and fasting days in the next two weeks to the board." }),
  check_weather: def({ name: "check_weather", tier: "ROUTINE", external: false, actors: ["scout", "runtime"], inPlans: true, agent: "scout", blockedWhenPaused: false, description: "Read the weather forecast (Open-Meteo) and flag rain or heat to the board." }),
  watch_competitors: def({ name: "watch_competitors", tier: "ROUTINE", external: false, actors: ["scout", "runtime"], inPlans: true, agent: "scout", blockedWhenPaused: false, description: "Sum up competitors' public Telegram channels: offers and prices." }),
  weekly_report: def({ name: "weekly_report", tier: "ROUTINE", external: false, actors: ["analyst", "runtime"], inPlans: true, agent: "analyst", blockedWhenPaused: false, description: "Weekly report to the owner on progress against the goal." }),
  broadcast_offer: def({ name: "broadcast_offer", tier: "IMPORTANT", external: true, actors: ["manager", "runtime"], inPlans: true, agent: "manager", blockedWhenPaused: true, description: "Message every opted-in customer about a campaign. Always waits for the owner." }),
  enable_winback: def({ name: "enable_winback", tier: "IMPORTANT", external: true, actors: ["manager", "runtime"], inPlans: true, agent: "manager", blockedWhenPaused: false, description: "Turn on win-back: one come-back offer to opted-in customers who haven't visited in 30 days. Always waits for the owner." }),
  create_event: def({ name: "create_event", tier: "IMPORTANT", external: true, actors: ["manager", "runtime"], inPlans: true, agent: "manager", blockedWhenPaused: false, description: "Announce an event with RSVPs through the bot. Always waits for the owner." }),

  // --- Runtime actions (not in plans) ---
  publish_post: def({ name: "publish_post", tier: "ROUTINE", external: true, actors: ["runtime"], inPlans: false, blockedWhenPaused: true, description: "Publish a post that is in the approved plan." }),
  send_brief: def({ name: "send_brief", tier: "ROUTINE", external: true, actors: ["runtime", "manager"], inPlans: false, blockedWhenPaused: false, description: "Send the owner the daily brief." }),
  activate_plan: def({ name: "activate_plan", tier: "NOTABLE", external: true, actors: ["runtime", "manager"], inPlans: false, blockedWhenPaused: false, description: "Replace the running plan with a new version inside the approved budget." }),
  activate_first_plan: def({ name: "activate_first_plan", tier: "IMPORTANT", external: true, actors: ["runtime", "manager"], inPlans: false, blockedWhenPaused: false, description: "Start the first plan of a goal. The owner approves the first plan of every goal." }),
  reschedule_post: def({ name: "reschedule_post", tier: "NOTABLE", external: true, actors: ["runtime", "manager"], inPlans: false, blockedWhenPaused: false, description: "Move or swap a scheduled post." }),
  change_goal: def({ name: "change_goal", tier: "IMPORTANT", external: true, actors: ["runtime", "manager", "owner"], inPlans: false, blockedWhenPaused: false, description: "Change the goal's target, deadline or budget." }),
  send_winback_message: def({ name: "send_winback_message", tier: "ROUTINE", external: true, actors: ["runtime"], inPlans: false, blockedWhenPaused: true, description: "Send one come-back offer to one opted-in customer (after the owner turned win-back on)." }),
  send_birthday_offer: def({ name: "send_birthday_offer", tier: "ROUTINE", external: true, actors: ["runtime"], inPlans: false, blockedWhenPaused: true, description: "Send a birthday-month offer to one opted-in customer (after the owner turned it on)." }),
  public_complaint_reply: def({ name: "public_complaint_reply", tier: "IMPORTANT", external: true, actors: ["manager", "runtime"], inPlans: false, blockedWhenPaused: true, description: "Reply publicly to a complaint." }),

  // --- Concierge (its whole toolset: nothing here creates a discount, changes a price or posts) ---
  concierge_answer: def({ name: "concierge_answer", tier: "ROUTINE", external: true, actors: ["concierge"], inPlans: false, blockedWhenPaused: false, description: "Answer a customer from the café's data." }),
  request_booking: def({ name: "request_booking", tier: "ROUTINE", external: true, actors: ["concierge"], inPlans: false, blockedWhenPaused: false, description: "Send a booking request to the owner to confirm." }),
  handoff: def({ name: "handoff", tier: "ROUTINE", external: true, actors: ["concierge"], inPlans: false, blockedWhenPaused: false, description: "Hand the conversation to the owner." }),
  post_insight: def({ name: "post_insight", tier: "ROUTINE", external: false, actors: ["concierge", "scout", "analyst", "designer", "copywriter", "runtime"], inPlans: false, blockedWhenPaused: false, description: "Post an insight or hand-off to the board for the Manager." }),
};

export function capability(name: string): CapabilityDef | undefined {
  return Object.prototype.hasOwnProperty.call(CAPABILITIES, name) ? CAPABILITIES[name] : undefined;
}

/** What the Concierge is allowed to do. A customer can't talk it into anything else. */
export const CONCIERGE_TOOLS = Object.values(CAPABILITIES)
  .filter((c) => c.actors.includes("concierge"))
  .map((c) => c.name);

export function planCapabilityGuide(): string {
  return Object.values(CAPABILITIES)
    .filter((c) => c.inPlans)
    .map((c) => `- ${c.name} (agent: ${c.agent}): ${c.description}`)
    .join("\n");
}
