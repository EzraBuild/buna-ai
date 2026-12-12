import { db } from "@/lib/db";
import { birr } from "@/lib/money";

/**
 * A customer's data at one café (docs/ENGINEERING.md "Data and privacy").
 *
 * /mydata sends exactly what is stored: a short summary, plus every row as a JSON file.
 * /delete removes the person and keeps only anonymous totals.
 *
 * Every table that refers to a customer is listed here with what /delete does to it; a test fails
 * if the schema gains one that isn't.
 */
export const CUSTOMER_DATA: Record<string, string> = {
  Customer: "deleted",
  Code: "kept without the person: the café's issued-code totals and budgets stay right",
  Redemption: "kept without the person: redemption totals, results and budgets stay right",
  Feedback: "the rating is kept without the person; the comment is deleted",
  Rsvp: "deleted for upcoming events; kept without the person for past events (attendance totals)",
  Booking: "deleted (the owner is told about upcoming ones)",
  LoyaltyCard: "deleted, with its stamps",
  Stamp: "deleted with the card",
  Conversation: "deleted, with its messages",
  Message: "deleted with the conversation",
  ChatContext: "deleted",
  // Operational records that can contain the person's id or words:
  Job: "deleted: queued and finished jobs about the customer, and their raw Telegram updates",
  AgentRun: "deleted: model runs that answered them (their prompts quote the customer), with steps and cached answers",
  OutboxMessage: "deleted: the log of messages sent to them",
  RateLimitBucket: "deleted: their claim and message counters",
  SandboxMessage: "deleted (the demo phone)",
};

export type CustomerExport = {
  cafe: string;
  exportedAt: string;
  profile: Record<string, unknown>;
  codes: { code: string; offer: string; status: string; issuedAt: string; expiresAt: string; redeemedAt: string | null }[];
  redemptions: { at: string; offer: string; bill: string | null; platform: string }[];
  loyaltyCard: { number: string; stamps: number; rewardsEarned: number; rewardsRedeemed: number; stampDates: string[] } | null;
  bookings: { startsAt: string; partySize: number; name: string; status: string }[];
  rsvps: { event: string; startsAt: string; partySize: number; status: string }[];
  feedback: { at: string; rating: number; comment: string | null }[];
  conversations: { status: string; messages: { from: string; text: string; at: string }[] }[];
  chat: { mode: string; flow: unknown } | null;
  /** Operational records about them (deleted by /delete as well). */
  systemRecords: { jobs: number; modelRuns: number; sentMessagesLog: number };
};

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

/** Jobs about this customer: their own jobs, and the raw Telegram updates they sent. */
const jobsAbout = (customerId: string, telegramUserId: string) => db.$queryRaw<{ id: string; status: string }[]>`
  SELECT id, status::text FROM jobs
  WHERE payload->>'customerId' = ${customerId}
     OR payload #>> '{message,from,id}' = ${telegramUserId}
     OR payload #>> '{callback_query,from,id}' = ${telegramUserId}`;

const runsAbout = (businessId: string, customerId: string) => db.$queryRaw<{ id: string }[]>`
  SELECT id FROM agent_runs WHERE "businessId" = ${businessId} AND input #>> '{inputs,customerId}' = ${customerId}`;

export async function exportCustomerData(customerId: string): Promise<CustomerExport> {
  const c = await db.customer.findUniqueOrThrow({
    where: { id: customerId },
    include: {
      business: { select: { name: true } },
      codes: { include: { campaign: { select: { name: true } } }, orderBy: { issuedAt: "asc" } },
      loyaltyCard: { include: { stampRows: { orderBy: { createdAt: "asc" } } } },
      bookings: { orderBy: { startsAt: "asc" } },
      rsvps: { include: { event: true }, orderBy: { createdAt: "asc" } },
      feedback: { orderBy: { createdAt: "asc" } },
      conversations: { include: { messages: { orderBy: { createdAt: "asc" } } }, orderBy: { createdAt: "asc" } },
    },
  });
  const redemptions = await db.redemption.findMany({ where: { customerId }, include: { campaign: { select: { name: true } } }, orderBy: { createdAt: "asc" } });
  const chat = await db.chatContext.findUnique({ where: { telegramUserId: c.telegramUserId } });
  const [jobs, runs, sent] = await Promise.all([jobsAbout(c.id, c.telegramUserId), runsAbout(c.businessId, c.id), db.outboxMessage.count({ where: { target: c.telegramUserId, OR: [{ businessId: c.businessId }, { businessId: null }] } })]);
  return {
    cafe: c.business.name,
    exportedAt: new Date().toISOString(),
    profile: {
      telegramUserId: c.telegramUserId,
      firstName: c.firstName,
      language: c.language,
      birthMonth: c.birthMonth,
      marketingConsent: c.marketingConsent,
      consentAt: iso(c.consentAt),
      holdoutGroup: c.holdout,
      visits: c.visits,
      firstSeenAt: iso(c.firstSeenAt),
      lastVisitAt: iso(c.lastVisitAt),
      lastWinbackAt: iso(c.lastWinbackAt),
      lastBirthdayOfferYear: c.lastBirthdayYear,
      blockedTheBot: c.botBlocked,
      testCustomer: c.isTest,
      createdAt: iso(c.createdAt),
    },
    codes: c.codes.map((k) => ({ code: k.code, offer: k.campaign.name, status: k.status, issuedAt: k.issuedAt.toISOString(), expiresAt: k.expiresAt.toISOString(), redeemedAt: iso(k.redeemedAt) })),
    redemptions: redemptions.map((r) => ({ at: r.createdAt.toISOString(), offer: r.campaign.name, bill: r.billCents === null ? null : birr(r.billCents), platform: r.platform })),
    loyaltyCard: c.loyaltyCard ? { number: c.loyaltyCard.number, stamps: c.loyaltyCard.stamps, rewardsEarned: c.loyaltyCard.rewardsEarned, rewardsRedeemed: c.loyaltyCard.rewardsRedeemed, stampDates: c.loyaltyCard.stampRows.map((s) => s.createdAt.toISOString()) } : null,
    bookings: c.bookings.map((b) => ({ startsAt: b.startsAt.toISOString(), partySize: b.partySize, name: b.name, status: b.status })),
    rsvps: c.rsvps.map((r) => ({ event: r.event.title, startsAt: r.event.startsAt.toISOString(), partySize: r.partySize, status: r.status })),
    feedback: c.feedback.map((f) => ({ at: f.createdAt.toISOString(), rating: f.rating, comment: f.comment })),
    conversations: c.conversations.map((v) => ({ status: v.status, messages: v.messages.map((m) => ({ from: m.role, text: m.text, at: m.createdAt.toISOString() })) })),
    chat: chat && chat.businessId === c.businessId ? { mode: chat.mode, flow: chat.flow } : null,
    systemRecords: { jobs: jobs.length, modelRuns: runs.length, sentMessagesLog: sent },
  };
}

export type DeleteResult = { deleted: boolean; upcomingBookings: number };

/** /delete: remove the person; keep only anonymous totals. One transaction. */
export async function deleteCustomerData(customerId: string, now: Date = new Date()): Promise<DeleteResult> {
  const c = await db.customer.findUnique({ where: { id: customerId } });
  if (!c) return { deleted: false, upcomingBookings: 0 };
  const tg = c.telegramUserId;
  const upcoming = await db.booking.findMany({ where: { customerId, startsAt: { gte: now }, status: { in: ["REQUESTED", "CONFIRMED"] } }, select: { startsAt: true, partySize: true } });
  await db.$transaction(
    async (tx) => {
      // Anonymous totals stay: redemptions, codes (SetNull), ratings, past RSVPs.
      await tx.redemption.updateMany({ where: { customerId }, data: { customerId: null } });
      await tx.feedback.updateMany({ where: { customerId }, data: { customerId: null, comment: null } });
      await tx.rsvp.deleteMany({ where: { customerId, event: { startsAt: { gte: now } } } });
      await tx.rsvp.updateMany({ where: { customerId }, data: { customerId: null } });
      await tx.chatContext.deleteMany({ where: { telegramUserId: tg, businessId: c.businessId } });
      // Operational records that hold their id or words. A job that is running right now (this very
      // /delete tap, for one) keeps its row but loses its payload; it finds the customer gone and stops.
      await tx.$executeRaw`
        UPDATE jobs SET payload = '{}'::jsonb WHERE status = 'RUNNING' AND (
          payload->>'customerId' = ${customerId}
          OR payload #>> '{message,from,id}' = ${tg}
          OR payload #>> '{callback_query,from,id}' = ${tg})`;
      await tx.$executeRaw`
        DELETE FROM jobs WHERE status <> 'RUNNING' AND (
          payload->>'customerId' = ${customerId}
          OR payload #>> '{message,from,id}' = ${tg}
          OR payload #>> '{callback_query,from,id}' = ${tg})`;
      await tx.$executeRaw`
        DELETE FROM llm_cache WHERE "runId" IN (SELECT id FROM agent_runs WHERE "businessId" = ${c.businessId} AND input #>> '{inputs,customerId}' = ${customerId})`;
      await tx.$executeRaw`DELETE FROM agent_runs WHERE "businessId" = ${c.businessId} AND input #>> '{inputs,customerId}' = ${customerId}`;
      await tx.outboxMessage.deleteMany({ where: { target: tg, status: { not: "SENDING" }, OR: [{ businessId: c.businessId }, { businessId: null }] } });
      await tx.rateLimitBucket.deleteMany({ where: { key: { in: [`claim:${c.businessId}:${tg}`, `concierge:${c.businessId}:${tg}`] } } });
      await tx.sandboxMessage.deleteMany({ where: { chatId: tg } });
      // Cascades: conversations and messages, bookings, the loyalty card and its stamps. Codes keep their row (SetNull).
      await tx.customer.delete({ where: { id: customerId } });
    },
    { maxWait: 20_000, timeout: 30_000 },
  );
  return { deleted: true, upcomingBookings: upcoming.length };
}
