import { requireAccess } from "@/lib/access";
import type { TenantDb } from "@/lib/tenant";
import { Badge, Card, Empty, PageHeader, Stat, Table, buttonClass } from "@/components/base";
import { Drawer } from "@/components/drawer";
import { DataTable } from "@/components/data-table";
import { ReplyForm, RunButton } from "@/components/client";
import { booking, closeConversation } from "../actions";
import { dayTimeLabel, shortDate } from "@/lib/time";

export const metadata = { title: "Customers" };

/** Open customer conversations, the ones handed to the owner first. */
function loadConversations(tdb: TenantDb, businessId: string) {
  return tdb.conversation.findMany({
    where: { businessId, kind: "customer", status: { in: ["HANDED_OFF", "OPEN"] } },
    include: { customer: true, messages: { orderBy: { createdAt: "desc" }, take: 6 } },
    orderBy: [{ status: "asc" }, { lastMessageAt: "desc" }],
    take: 20,
  });
}

type ConversationRow = Awaited<ReturnType<typeof loadConversations>>[number];

function Conversations({ list, canEdit }: { list: ConversationRow[]; canEdit: boolean }) {
  return (
    <ul className="space-y-3">
      {list.map((c) => (
        <li key={c.id} className={`border p-3 ${c.status === "HANDED_OFF" ? "border-line border-l-2 border-l-warn bg-warn/[0.04]" : "border-line"}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium">
              {c.customer?.firstName ?? "Customer"} {c.status === "HANDED_OFF" && <Badge tone="warn">needs you: {c.handoffReason}</Badge>}
            </span>
            <span className="font-mono text-[11px] text-dim">{dayTimeLabel(c.lastMessageAt)}</span>
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            {[...c.messages].reverse().map((m) => (
              <li key={m.id} className={m.role === "customer" ? "text-foreground" : "text-muted-foreground"}>
                <span className="mr-1.5 font-mono text-[10px] uppercase tracking-wider text-dim">{m.role === "bot" ? "Buna" : m.role === "owner" ? "You" : "Them"}</span> {m.text}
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
  );
}

export default async function Customers() {
  const { business, canEdit, tdb } = await requireAccess();
  const [list, conversations, bookings, events, cards, feedback, customerCount, optedIn, returning] = await Promise.all([
    tdb.customer.findMany({ where: { businessId: business.id }, orderBy: { createdAt: "desc" }, take: 300, include: { _count: { select: { codes: true } } } }),
    loadConversations(tdb, business.id),
    tdb.booking.findMany({ where: { businessId: business.id }, include: { customer: true }, orderBy: { startsAt: "desc" }, take: 20 }),
    tdb.event.findMany({ where: { businessId: business.id }, include: { rsvps: { include: { customer: true } } }, orderBy: { startsAt: "desc" }, take: 5 }),
    tdb.loyaltyCard.findMany({ where: { businessId: business.id }, include: { customer: true }, orderBy: { updatedAt: "desc" }, take: 20 }),
    tdb.feedback.findMany({ where: { businessId: business.id }, include: { customer: true }, orderBy: { createdAt: "desc" }, take: 20 }),
    tdb.customer.count({ where: { businessId: business.id } }),
    tdb.customer.count({ where: { businessId: business.id, marketingConsent: true } }),
    tdb.customer.count({ where: { businessId: business.id, visits: { gte: 2 } } }),
  ]);
  const avg = feedback.length ? feedback.reduce((s, f) => s + f.rating, 0) / feedback.length : null;
  const handedOff = conversations.filter((c) => c.status === "HANDED_OFF");
  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        info="Everyone here started the café's bot. Offers go only to customers who said yes, and the Concierge hands a conversation to you when it isn't sure."
        action={
          <div className="flex flex-wrap gap-2">
            <Drawer title="Events and RSVPs" description="Buna proposes events in the plan; each one waits for your OK." trigger={<>Events <span className="font-mono text-[12px] text-muted-foreground">{events.length}</span></>} triggerClassName="inline-flex h-9 items-center gap-2 border border-line-strong bg-card px-3 text-[13px] transition-colors hover:bg-accent">
              <div className="p-6">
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
              </div>
            </Drawer>
            <Drawer title="Ratings" description="After a redeemed visit the bot asks for a one-tap rating; everyone who rates gets your review link." trigger={<>Ratings <span className="font-mono text-[12px] text-muted-foreground">{avg ? avg.toFixed(1) : feedback.length}</span></>} triggerClassName="inline-flex h-9 items-center gap-2 border border-line-strong bg-card px-3 text-[13px] transition-colors hover:bg-accent">
              <div className="p-6">
          {feedback.length === 0 ? (
            <p className="text-sm text-muted-foreground">After a redeemed visit, the bot asks for a one-tap rating. Everyone who rates gets your review link.</p>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {feedback.map((f) => (
                <li key={f.id}>
                  <span className="font-medium">{"★".repeat(f.rating)}</span>
                  <span className="text-dim">{"★".repeat(5 - f.rating)}</span> {f.customer?.firstName ?? "Customer"}
                  {f.comment && <span className="text-muted-foreground">: &ldquo;{f.comment}&rdquo;</span>}
                  {f.reviewLinkSent && <span className="text-xs text-muted-foreground"> · review link sent</span>}
                </li>
              ))}
            </ul>
          )}
              </div>
            </Drawer>
            <Drawer title="Loyalty cards" description={`${business.loyaltyReward} after ${business.loyaltyStampsGoal} stamps. A stamp is added with every redeemed code.`} trigger={<>Loyalty <span className="font-mono text-[12px] text-muted-foreground">{cards.length}</span></>} triggerClassName="inline-flex h-9 items-center gap-2 border border-line-strong bg-card px-3 text-[13px] transition-colors hover:bg-accent">
        {cards.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-muted-foreground">Cards appear when customers redeem a code or send /card. Reward: {business.loyaltyReward} after {business.loyaltyStampsGoal} stamps.</p>
        ) : (
          <Table head={["Card", "Customer", "Stamps", "Rewards"]} className="border-0">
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
            </Drawer>
          </div>
        }
      />
      <div className="grid grid-cols-2 gap-5 xl:grid-cols-4">
        <Stat label="Customers" value={customerCount} />
        <Stat label="Opted in to offers" value={optedIn} hint={customerCount ? `${Math.round((optedIn / customerCount) * 100)}%` : undefined} />
        <Stat label="Returning (2+ visits)" value={returning} />
        <Stat label="Average rating" value={avg ? avg.toFixed(1) : "-"} hint={`${feedback.length} ratings`} />
      </div>

      <div className="grid items-stretch gap-5 xl:grid-cols-2 [&>*]:h-full">
      <Card
        title="Concierge inbox"
        description={`${handedOff.length} waiting for you`}
        action={
          conversations.length > 2 ? (
            <Drawer title="All conversations" description="The newest first. Reply here or in Telegram." width="max-w-3xl" trigger={`All ${conversations.length}`} triggerClassName="text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              <div className="p-6">
                <Conversations list={conversations} canEdit={canEdit} />
              </div>
            </Drawer>
          ) : undefined
        }
      >
        {conversations.length === 0 ? (
          <Empty title="No conversations yet">The Concierge answers questions about the menu, hours and location, takes bookings, and hands over to you when it isn&apos;t sure.</Empty>
        ) : (
          <Conversations list={[...handedOff, ...conversations.filter((c) => c.status !== "HANDED_OFF")].slice(0, 2)} canEdit={canEdit} />
        )}
      </Card>

      <Card title="Bookings" description="Table requests the Concierge took in the bot" flush>
        {bookings.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-muted-foreground">No booking requests yet. The Concierge takes them in the bot and checks your tables.</p>
        ) : (
          <Table head={["When", "Name", "People", "Status", ""]} className="border-0">
            {bookings.map((b) => (
              <tr key={b.id}>
                <td className="px-3 py-2 font-mono text-[12px]">{shortDate(b.startsAt)}, {dayTimeLabel(b.startsAt)}</td>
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

      </div>

      <Card title="Who's in the bot" description={`${customerCount} customers · offers go only to those who said yes`} flush>
        <div className="p-3">
          <DataTable
            caption="Customers"
            searchPlaceholder="Search names"
            tags={["Opted in", "Not opted in"]}
            defaultSort={{ col: 4, dir: "desc" }}
            empty="No customers yet. They appear when someone taps an offer link or starts the café's bot."
            columns={[
              { label: "Name", sortable: true },
              { label: "Language" },
              { label: "Offers" },
              { label: "Visits", sortable: true, align: "right" },
              { label: "Codes", sortable: true, align: "right" },
              { label: "Since", sortable: true },
            ]}
            rows={list.map((c) => ({
              key: c.id,
              tag: c.marketingConsent ? "Opted in" : "Not opted in",
              text: `${c.firstName ?? ""} ${c.language}`,
              sort: [c.firstName ?? "", c.language, c.marketingConsent ? 1 : 0, c.visits, c._count.codes, c.createdAt.getTime()],
              cells: [
                <span key="n" className="font-medium">{c.firstName ?? "Customer"}{c.holdout && <span className="ml-2 font-mono text-[10px] uppercase tracking-wider text-dim">holdout</span>}</span>,
                <span key="l" className="font-mono text-[12px]">{c.language === "am" ? <span lang="am">አማርኛ</span> : "English"}</span>,
                c.marketingConsent ? <Badge key="o" tone="good">opted in</Badge> : <Badge key="o">no offers</Badge>,
                <span key="v" className="font-mono tabular-nums">{c.visits}</span>,
                <span key="c" className="font-mono tabular-nums">{c._count.codes}</span>,
                <span key="s" className="font-mono text-[12px] text-muted-foreground">{shortDate(c.createdAt)}</span>,
              ],
            }))}
          />
        </div>
      </Card>

    </div>
  );
}
