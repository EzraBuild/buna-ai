import { db } from "@/lib/db";
import type { Business, Member } from "@/generated/prisma/client";
import { editKeyboard, sendMessage } from "@/lib/telegram/api";
import { decideApproval } from "@/lib/runtime/approvals";
import { agreeMeasure, resolveTarget } from "@/lib/agents/manager/hiring";
import { setFlow } from "@/lib/telegram/context";

export type OwnerAction = { kind: string; id: string; action?: string; chatId: string; messageId: number | null; telegramUserId: string };

/**
 * Owner button taps. Every tap is checked against the sender's Telegram id: the member was
 * resolved as an OWNER of this business by the router, and each handler checks that the
 * object (approval, goal, post, booking) belongs to the same business.
 */
export async function handleOwnerAction(business: Business, member: Member, a: OwnerAction): Promise<unknown> {
  const reply = (text: string) => sendMessage(a.chatId, text);
  const clear = () => (a.messageId ? editKeyboard(a.chatId, a.messageId).catch(() => {}) : Promise.resolve());

  switch (a.kind) {
    case "ap": {
      const decision = a.action === "y" ? "approve" : a.action === "n" ? "reject" : "change";
      const res = await decideApproval(a.id, decision, { telegramUserId: a.telegramUserId });
      await reply(res.message);
      if (res.ok && decision === "change") await setFlow(a.telegramUserId, { kind: "approval_change", approvalId: a.id });
      return res;
    }
    case "goal": {
      const goal = await db.goal.findUnique({ where: { id: a.id } });
      if (!goal || goal.businessId !== business.id) return reply("That goal isn't available.");
      await clear();
      if (a.action === "agree") return agreeMeasure(business, goal, a.chatId);
      if (a.action === "change") return reply("Tell me what to change: the number, the deadline or the budget.");
      if (a.action === "range" || a.action === "keep") return resolveTarget(business, goal, a.chatId, a.action);
      if (a.action === "next") {
        if (goal.status !== "REVIEW" || !goal.nextGoalProposal) return reply("There's no proposed next goal right now.");
        await db.goal.update({ where: { id: goal.id }, data: { status: "DONE" } });
        const { startGoal } = await import("@/lib/agents/manager/hiring");
        return startGoal(business, member, a.chatId, goal.nextGoalProposal);
      }
      return null;
    }
    case "post": {
      const { handlePostDecision } = await import("@/lib/content/review");
      return handlePostDecision(business, member, a.id, a.action ?? "", a.chatId, a.messageId);
    }
    case "bk": {
      const { decideBooking } = await import("@/lib/customers/bookings");
      await clear();
      return reply((await decideBooking(business, a.id, a.action === "y")).message);
    }
    case "rv": {
      const rsvp = await db.rsvp.findUnique({ where: { id: a.id }, include: { event: true, customer: true } });
      if (!rsvp || rsvp.businessId !== business.id) return reply("That RSVP isn't available.");
      if (!rsvp.customer) return reply("That customer deleted their data, so the RSVP no longer applies.");
      await clear();
      const yes = a.action === "y";
      await db.rsvp.update({ where: { id: rsvp.id }, data: { status: yes ? "CONFIRMED" : "DECLINED" } });
      await sendMessage(
        rsvp.customer.telegramUserId,
        yes ? `You're confirmed for ${rsvp.event.title} at ${business.name} (${rsvp.partySize}). See you there!` : `Sorry, ${business.name} can't confirm your place for ${rsvp.event.title}.`,
      );
      return reply(yes ? "Confirmed. I've told them." : "Declined. I've told them.");
    }
    case "lvl": {
      const level = Number(a.id);
      await clear();
      if (a.action !== "y" || ![2, 3].includes(level)) return reply("OK, I'll stay at my current level.");
      await db.business.update({ where: { id: business.id }, data: { autonomyLevel: level, approvedStreak: 0 } });
      return reply(level === 2 ? "Thanks! I'm now at level 2 (Trusted): I'll post on time if you haven't answered, and report changes in the brief." : "Thanks! I'm now at level 3 (Autopilot). Important actions still wait for you.");
    }
    case "gr": {
      const goal = await db.goal.findUnique({ where: { id: a.id } });
      const rating = Number(a.action);
      if (!goal || goal.businessId !== business.id || !(rating >= 1 && rating <= 5)) return reply("That rating isn't available.");
      await db.goal.update({ where: { id: goal.id }, data: { ownerRating: rating } });
      return reply(rating >= 4 ? "Thank you! Tap “Start the next goal” when you're ready." : "Thanks for being honest. Tell me what I should do better, in your own words.");
    }
    case "kit": {
      const { sendKit } = await import("@/lib/content/kits");
      return sendKit(business, a.id, a.chatId);
    }
    default:
      return reply("That button isn't available any more.");
  }
}
