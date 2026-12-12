import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { isSandbox, SANDBOX_CHANNEL_ID, SANDBOX_PERSONAS } from "@/lib/telegram/sandbox";
import { PageHeader, Notice, buttonClass } from "@/components/base";
import { RunButton } from "@/components/client";
import { AutoRefresh, Phone, type SandboxMsg } from "./phone";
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
  const { business, canEdit } = await requireAccess();
  if (!isSandbox()) {
    return (
      <div>
        <PageHeader title="Telegram sandbox" />
        <Notice tone="info">A real bot token is configured, so Buna talks to Telegram directly. The sandbox is only for local development and demos without a token.</Notice>
      </div>
    );
  }
  const owner = await db.member.findFirst({ where: { businessId: business.id, role: "OWNER", telegramUserId: String(SANDBOX_PERSONAS.owner.id) } });
  const ready = Boolean(owner) && business.telegramChannelId === SANDBOX_CHANNEL_ID;
  const chats = [String(SANDBOX_PERSONAS.owner.id), String(SANDBOX_PERSONAS.staff.id), String(SANDBOX_PERSONAS.customer.id), SANDBOX_CHANNEL_ID];
  const rows = await db.sandboxMessage.findMany({ where: { chatId: { in: chats } }, orderBy: { createdAt: "asc" }, take: 600 });
  const of = (id: string) => rows.filter((r) => r.chatId === id).slice(-80).map(toMsg);

  return (
    <div className="space-y-4">
      <AutoRefresh />
      <PageHeader
        eyebrow="Telegram sandbox · no bot token"
        title="Telegram sandbox"
        subtitle="No bot token is set, so this is where the bot's chats happen. Same router, same jobs, same policy gate as real Telegram."
        action={
          <div className="flex flex-wrap gap-2">
            {canEdit && <RunButton run={sandboxTick} label="Run the scheduler now" className={buttonClass.secondary} />}
            {canEdit && <RunButton run={clearSandbox} label="Clear chats" className={buttonClass.secondary} confirm="Clear all sandbox chats?" />}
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
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Phone title="Buna" subtitle={`You, the owner of ${business.name}`} persona="owner" messages={of(chats[0])} placeholder="Tell Buna what you want…" />
        <Phone title="Buna" subtitle="Hanna at the counter (staff)" persona="staff" messages={of(chats[1])} placeholder="Send a code, e.g. K7Q-42" />
        <Phone title={business.name} subtitle="Selam, a customer" persona="customer" messages={of(chats[2])} placeholder="Ask about the menu…" />
        <Phone title={business.telegramChannelTitle ?? "Café channel"} subtitle="The café's Telegram channel" messages={of(chats[3])} channel />
      </div>
    </div>
  );
}
