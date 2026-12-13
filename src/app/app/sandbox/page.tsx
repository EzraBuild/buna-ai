import { requireAccess } from "@/lib/access";
import { isSandbox, SANDBOX_CHANNEL_ID, SANDBOX_PERSONAS } from "@/lib/telegram/sandbox";
import { PageHeader, Notice, buttonClass } from "@/components/base";
import { RunButton } from "@/components/client";
import { AutoRefresh, SandboxChats, type SandboxMsg } from "./phone";
import { clearSandbox, sandboxTick, setupSandbox } from "./actions";

export const metadata = { title: "Telegram sandbox" };

const toMsg = (m: { id: string; direction: string; messageId: number; text: string; keyboard: unknown; photoUrl: string | null; photoData: string | null; createdAt: Date }): SandboxMsg => ({
  id: m.id,
  direction: m.direction,
  messageId: m.messageId,
  text: m.text,
  keyboard: (m.keyboard ?? null) as SandboxMsg["keyboard"],
  photoUrl: m.photoUrl,
  photoData: m.photoData,
  at: m.createdAt.toISOString(),
});

export default async function SandboxPage() {
  const { business, canEdit, tdb } = await requireAccess();
  if (!isSandbox()) {
    return (
      <div>
        <PageHeader title="Telegram sandbox" />
        <Notice tone="info">A real bot token is configured, so Buna talks to Telegram directly. The sandbox is only for local development and demos without a token.</Notice>
      </div>
    );
  }
  const owner = await tdb.member.findFirst({ where: { businessId: business.id, role: "OWNER", telegramUserId: String(SANDBOX_PERSONAS.owner.id) } });
  const ready = Boolean(owner) && business.telegramChannelId === SANDBOX_CHANNEL_ID;
  const chats = [String(SANDBOX_PERSONAS.owner.id), String(SANDBOX_PERSONAS.staff.id), String(SANDBOX_PERSONAS.customer.id), SANDBOX_CHANNEL_ID];
  const rows = await tdb.sandboxMessage.findMany({ where: { chatId: { in: chats } }, orderBy: { createdAt: "asc" }, take: 600 });
  const of = (id: string) => rows.filter((r) => r.chatId === id).slice(-80).map(toMsg);

  return (
    <div className="space-y-5">
      <AutoRefresh />
      <PageHeader
        title="Telegram sandbox"
        info="No bot token is set, so the bot's chats happen here: you as the owner, Hanna at the counter, Selam the customer, and the café's channel. Same router, same jobs and the same policy gate as real Telegram."
        action={
          <div className="flex flex-wrap gap-2">
            {canEdit && <RunButton run={sandboxTick} label="Run the scheduler now" className={buttonClass.secondary} />}
            {canEdit && <RunButton run={clearSandbox} label="Clear chats" className={buttonClass.secondary} confirm="Clear all sandbox chats? The sandbox phones are shared by every café on this deployment, so this clears them for all of them." />}
          </div>
        }
      />
      {!ready && (
        <Notice tone="warn">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Link the sandbox owner and staff phones to {business.name}, and make the bot an admin of the sandbox channel.</span>
            {canEdit && <RunButton run={setupSandbox} label="Set up the sandbox" className={buttonClass.primary} />}
          </div>
        </Notice>
      )}
      <SandboxChats
        chats={[
          { key: "owner", name: "Buna", as: "Owner", subtitle: `bot · you own ${business.name}`, persona: "owner", placeholder: "Tell Buna what you want…", messages: of(chats[0]) },
          { key: "staff", name: "Buna", as: "Staff", subtitle: "bot · you're Hanna at the counter", persona: "staff", placeholder: "Send a code, e.g. K7Q-42", messages: of(chats[1]) },
          { key: "customer", name: business.name, as: "Customer", subtitle: "café bot · you're Selam", persona: "customer", placeholder: "Ask about the menu…", messages: of(chats[2]) },
          { key: "channel", name: business.telegramChannelTitle ?? "Café channel", as: "Channel", subtitle: "channel · the café's posts", channel: true, messages: of(chats[3]) },
        ]}
        canEdit={canEdit}
      />
    </div>
  );
}
