import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { Badge, Card, Empty, PageHeader, Stat, Table, buttonClass } from "@/components/base";
import { ReplyForm, RunButton } from "@/components/client";
import { booking, closeConversation } from "../actions";
import { dayTimeLabel, shortDate } from "@/lib/time";

export default async function Customers() {
  const { business, canEdit } = await requireAccess();
  const [conversations, bookings, events, cards, feedback, customerCount, optedIn, returning] = await Promise.all([
    db.conversation.findMany({
      where: { businessId: business.id, kind: "customer", status: { in: ["HANDED_OFF", "OPEN"] } },
      include: { customer: true, messages: { orderBy: { createdAt: "desc" }, take: 6 } },
      orderBy: [{ status: "asc" }, { lastMessageAt: "desc" }],
      take: 20,
    }),
    db.booking.findMany({ where: { businessId: business.id }, include: { customer: true }, orderBy: { startsAt: "desc" }, take: 20 }),
    db.event.findMany({ where: { businessId: business.id }, include: { rsvps: { include: { customer: true } } }, orderBy: { startsAt: "desc" }, take: 5 }),
    db.loyaltyCard.findMany({ where: { businessId: business.id }, include: { customer: true }, orderBy: { updatedAt: "desc" }, take: 20 }),
    db.feedback.findMany({ where: { businessId: business.id }, include: { customer: true }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.customer.count({ where: { businessId: business.id } }),
    db.customer.count({ where: { businessId: business.id, marketingConsent: true } }),
    db.customer.count({ where: { businessId: business.id, visits: { gte: 2 } } }),
  ]);
  const avg = feedback.length ? feedback.reduce((s, f) => s + f.rating, 0) / feedback.length : null;
  const handedOff = conversations.filter((c) => c.status === "HANDED_OFF");
  return (
    <div className="space-y-5">
      <PageHeader title="Customers" subtitle="Everyone here started the café's bot. Offers go only to those who said yes." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Customers" value={customerCount} />
        <Stat label="Opted in to offers" value={optedIn} hint={customerCount ? `${Math.round((optedIn / customerCount) * 100)}%` : undefined} />
        <Stat label="Returning (2+ visits)" value={returning} />
        <Stat label="Average rating" value={avg ? avg.toFixed(1) : "-"} hint={`${feedback.length} ratings`} />
      </div>

      <Card title={`Concierge inbox · ${handedOff.length} waiting for you`}>
        {conversations.length === 0 ? (
          <Empty title="No conversations yet">The Concierge answers questions about the menu, hours and location, takes bookings, and hands over to you when it isn&apos;t sure.</Empty>
        ) : (
          <ul className="space-y-3">
            {conversations.map((c) => (
              <li key={c.id} className={`rounded-xl border p-3 ${c.status === "HANDED_OFF" ? "border-amber-300 bg-amber-50/50" : "border-border"}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {c.customer?.firstName ?? "Customer"} {c.status === "HANDED_OFF" && <Badge tone="warn">needs you: {c.handoffReason}</Badge>}
                  </span>
                  <span className="text-xs text-muted-foreground">{dayTimeLabel(c.lastMessageAt)}</span>
                </div>
                <ul className="mt-2 space-y-1 text-sm">
                  {[...c.messages].reverse().map((m) => (
                    <li key={m.id} className={m.role === "customer" ? "text-espresso" : "text-muted-foreground"}>
                      <span className="text-xs uppercase tracking-wide text-muted-foreground">{m.role === "bot" ? "Buna" : m.role === "owner" ? "You" : "Them"}</span> {m.text}
                    </li>
                  ))}
                </ul>
                <ReplyForm conversationId={c.id} disabled={!canEdit} />
                <div className="mt-1">
                  <RunButton run={closeConversation.bind(null, c.id)} label="Mark done" disabled={!canEdit} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Bookings">
        {bookings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No booking requests yet.</p>
        ) : (
          <Table head={["When", "Name", "People", "Status", ""]}>
            {bookings.map((b) => (
              <tr key={b.id}>
                <td className="px-3 py-2">{shortDate(b.startsAt)}, {dayTimeLabel(b.startsAt)}</td>
                <td className="px-3 py-2">{b.name}</td>
                <td className="px-3 py-2 tabular-nums">{b.partySize}</td>
                <td className="px-3 py-2"><Badge tone={b.status === "CONFIRMED" ? "good" : b.status === "REQUESTED" ? "warn" : "neutral"}>{b.status.toLowerCase()}</Badge></td>
                <td className="px-3 py-2">
                  {b.status === "REQUESTED" && (
                    <span className="flex gap-2">
                      <RunButton run={booking.bind(null, b.id, true)} label="Confirm" className={buttonClass.small} disabled={!canEdit} />
                      <RunButton run={booking.bind(null, b.id, false)} label="Decline" className={buttonClass.small} disabled={!canEdit} />
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Events and RSVPs">
          {events.length === 0 ? (
            <p className="text-sm text-muted-foreground">No events. Buna proposes them in the plan, and each one waits for your OK.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {events.map((e) => (
                <li key={e.id}>
                  <span className="font-medium">{e.title}</span> · {shortDate(e.startsAt)} · {e.rsvps.filter((r) => r.status !== "DECLINED").reduce((s, r) => s + r.partySize, 0)} of {e.capacity} places
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Ratings">
          {feedback.length === 0 ? (
            <p className="text-sm text-muted-foreground">After a redeemed visit, the bot asks for a one-tap rating. Everyone who rates gets your review link.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {feedback.map((f) => (
                <li key={f.id}>
                  <span className="font-medium">{"★".repeat(f.rating)}</span>
                  <span className="text-latte">{"★".repeat(5 - f.rating)}</span> {f.customer?.firstName ?? "Customer"}
                  {f.comment && <span className="text-muted-foreground">: &ldquo;{f.comment}&rdquo;</span>}
                  {f.reviewLinkSent && <span className="text-xs text-muted-foreground"> · review link sent</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Loyalty cards">
        {cards.length === 0 ? (
          <p className="text-sm text-muted-foreground">Cards appear when customers redeem a code or send /card. Reward: {business.loyaltyReward} after {business.loyaltyStampsGoal} stamps.</p>
        ) : (
          <Table head={["Card", "Customer", "Stamps", "Rewards earned"]}>
            {cards.map((c) => (
              <tr key={c.id}>
                <td className="px-3 py-2 font-mono text-xs">{c.number}</td>
                <td className="px-3 py-2">{c.customer.firstName ?? "Customer"}</td>
                <td className="px-3 py-2 tabular-nums">{c.stamps} of {business.loyaltyStampsGoal}</td>
                <td className="px-3 py-2 tabular-nums">{c.rewardsEarned}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
