import { db } from "@/lib/db";
import { requireAccess } from "@/lib/access";
import { env } from "@/lib/env";
import { Badge, Card, Notice, PageHeader, buttonClass } from "@/components/base";
import type { MenuItemDraft } from "@/lib/agents/reader";
import {
  ActionButton,
  CompetitorForm,
  CopyLink,
  DetailsForm,
  ImportReview,
  MenuItemForm,
  MenuPhotoForm,
  MenuTextForm,
  SettingsForm,
  StaffForm,
  VoiceForm,
} from "./forms";
import * as actions from "./actions";
import { advanceDemoClock } from "../actions";
import { RunButton } from "@/components/client";

type Hours = Record<string, { open: string; close: string } | null>;

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ import?: string; connected?: string; error?: string }> }) {
  const { business, member, canEdit } = await requireAccess();
  const sp = await searchParams;
  const [members, menu, voice, accounts, competitors, pendingImport] = await Promise.all([
    db.member.findMany({ where: { businessId: business.id, active: true, role: { in: ["OWNER", "STAFF"] } }, orderBy: [{ role: "asc" }, { createdAt: "asc" }] }),
    db.menuItem.findMany({ where: { businessId: business.id }, orderBy: [{ category: "asc" }, { name: "asc" }] }),
    db.voiceExample.findMany({ where: { businessId: business.id }, orderBy: { createdAt: "desc" }, take: 30 }),
    db.platformAccount.findMany({ where: { businessId: business.id } }),
    db.competitor.findMany({ where: { businessId: business.id, active: true } }),
    sp.import
      ? db.menuImport.findFirst({ where: { id: sp.import, businessId: business.id, status: "READY" } })
      : db.menuImport.findFirst({ where: { businessId: business.id, status: "READY" }, orderBy: { createdAt: "desc" } }),
  ]);
  const bot = env().TELEGRAM_BOT_USERNAME?.replace(/^@/, "");
  const sandboxPlatforms = process.env.PLATFORM_SANDBOX === "1";
  const hasKeys = (p: string) => (p === "TIKTOK" ? Boolean(env().TIKTOK_CLIENT_KEY) : Boolean(env().META_APP_ID));
  const link = (param: string) => (bot ? `https://t.me/${bot}?start=${param}` : null);
  const owner = members.find((m) => m.id === member.id) ?? members.find((m) => m.role === "OWNER");
  const staff = members.filter((m) => m.role === "STAFF");
  const acct = (p: string) => accounts.find((a) => a.platform === p);
  const connectedCount = accounts.filter((a) => a.status === "CONNECTED").length;
  const rules = business.tableRules as { tables?: number; maxPartySize?: number };

  const checklist = [
    { done: menu.length > 0, label: "Menu imported and checked", href: "#menu" },
    { done: Boolean(owner?.telegramUserId), label: "Your Telegram linked", href: "#telegram" },
    { done: Boolean(business.telegramChannelId), label: "Bot added as admin of your Telegram channel", href: "#telegram" },
    { done: staff.some((s) => s.telegramUserId), label: "Staff who confirm codes added", href: "#telegram" },
    { done: connectedCount >= 2, label: "Two or more platforms connected", href: "#platforms" },
    { done: voice.length >= 3, label: "A few past posts, so Buna learns your voice", href: "#voice" },
    { done: menu.some((m) => m.costFloorCents > 0), label: "Cost floors set", href: "#menu" },
    { done: Boolean(business.reviewLink), label: "Google review link", href: "#details" },
    { done: business.privacyRegistered, label: "Data-controller registration", href: "#details" },
  ];

  return (
    <div className="space-y-5">
      <PageHeader title="Setup" subtitle="About 10 minutes. After this, you'll run Buna from Telegram." />
      {!canEdit && <Notice tone="warn">You&apos;re viewing the demo café read-only.</Notice>}
      {sp.connected && <Notice tone="good">{sp.connected} connected.</Notice>}
      {sp.error && <Notice tone="bad">{sp.error}</Notice>}

      <Card title={`Checklist · ${checklist.filter((c) => c.done).length} of ${checklist.length}`}>
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {checklist.map((c) => (
            <li key={c.label}>
              <a href={c.href} className="flex items-center gap-2 text-sm">
                <span className={c.done ? "text-emerald-600" : "text-latte"}>{c.done ? "●" : "○"}</span>
                <span className={c.done ? "text-muted-foreground line-through" : "text-espresso"}>{c.label}</span>
              </a>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Telegram" className="scroll-mt-4" action={<span id="telegram" />}>
        {!bot && <Notice tone="warn">TELEGRAM_BOT_USERNAME isn&apos;t set, so links can&apos;t be shown yet.</Notice>}
        <div className="space-y-4 text-sm">
          <div>
            <div className="font-medium">1. Link your own Telegram</div>
            {owner?.telegramUserId ? (
              <p className="mt-1 text-muted-foreground">
                Linked as {owner.telegramName ?? "you"}. <ActionButton run={actions.resetOwnerLink} label="Use a different account" disabled={!canEdit} />
              </p>
            ) : canEdit && owner && link(`own_${owner.linkToken}`) ? (
              <p className="mt-1 text-muted-foreground">
                Open this on your phone: <CopyLink url={link(`own_${owner.linkToken}`)!} />
              </p>
            ) : (
              <p className="mt-1 text-muted-foreground">Not linked yet.</p>
            )}
          </div>
          <div>
            <div className="font-medium">2. Make the bot an admin of your channel</div>
            {business.telegramChannelId ? (
              <p className="mt-1 text-muted-foreground">
                Posting to <strong>{business.telegramChannelTitle ?? "your channel"}</strong>. <Badge tone="good">connected</Badge>
              </p>
            ) : (
              <p className="mt-1 text-muted-foreground">
                In your channel: Settings → Administrators → Add admin → @{bot ?? "your_bot"}, with &ldquo;Post messages&rdquo; on. Do it from the Telegram account you linked above.
              </p>
            )}
          </div>
          <div>
            <div className="font-medium">3. Staff who confirm codes at the counter</div>
            <ul className="mt-2 space-y-2">
              {staff.length === 0 && <li className="text-muted-foreground">No staff yet.</li>}
              {staff.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{s.name}</span>
                  {s.telegramUserId ? <Badge tone="good">linked</Badge> : canEdit && link(`stf_${s.linkToken}`) ? <CopyLink url={link(`stf_${s.linkToken}`)!} /> : <Badge>not linked</Badge>}
                  <ActionButton run={actions.removeMember.bind(null, s.id)} label="Remove" confirm={`Remove ${s.name}?`} disabled={!canEdit} />
                </li>
              ))}
            </ul>
            <div className="mt-3">
              <StaffForm disabled={!canEdit} />
            </div>
          </div>
        </div>
      </Card>

      <Card title="Menu" action={<span id="menu" />}>
        <div className="space-y-4">
          {pendingImport && (
            <ImportReview key={pendingImport.id} importId={pendingImport.id} items={(pendingImport.items ?? []) as unknown as MenuItemDraft[]} disabled={!canEdit} />
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-1 text-sm font-medium">Photograph your menu</div>
              <MenuPhotoForm disabled={!canEdit} />
              <p className="mt-1 text-xs text-muted-foreground">You can also send the photo to the bot in Telegram.</p>
            </div>
            <div>
              <div className="mb-1 text-sm font-medium">Or paste it</div>
              <MenuTextForm disabled={!canEdit} />
            </div>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between text-sm font-medium">
              <span>{menu.length} items</span>
              <span className="text-xs font-normal text-muted-foreground">Cost floor: no offer ever sells the item below this price.</span>
            </div>
            <div className="divide-y divide-border">
              {menu.map((m) => (
                <MenuItemForm
                  key={`${m.id}-${m.updatedAt.getTime()}`}
                  disabled={!canEdit}
                  item={{ id: m.id, name: m.name, nameAm: m.nameAm, category: m.category, priceBirr: m.priceCents / 100, costFloorBirr: m.costFloorCents / 100, fastingFriendly: m.fastingFriendly, available: m.available, neverDiscount: m.neverDiscount, pinned: m.pinned }}
                />
              ))}
              {canEdit && <MenuItemForm disabled={!canEdit} />}
            </div>
          </div>
        </div>
      </Card>

      <Card title="Your voice" action={<span id="voice" />}>
        <p className="mb-3 text-sm text-muted-foreground">Paste a few past posts. The Copywriter learns your tone from these and from your edits.</p>
        <VoiceForm disabled={!canEdit} />
        <ul className="mt-4 space-y-2">
          {voice.map((v) => (
            <li key={v.id} className="flex items-start justify-between gap-3 rounded-lg bg-secondary/60 p-2 text-sm">
              <span lang={v.language} className="whitespace-pre-wrap">{v.text}</span>
              <span className="flex shrink-0 items-center gap-2">
                <Badge>{v.source === "OWNER_EDIT" ? "your edit" : v.language}</Badge>
                <ActionButton run={actions.deleteVoiceExample.bind(null, v.id)} label="✕" disabled={!canEdit} />
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Platforms" action={<span id="platforms" />}>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["FACEBOOK", "INSTAGRAM", "TIKTOK"] as const).map((p) => {
            const a = acct(p);
            const name = p === "TIKTOK" ? "TikTok" : p.charAt(0) + p.slice(1).toLowerCase();
            const connectHref = p === "TIKTOK" ? "/api/connect/tiktok" : "/api/connect/meta";
            return (
              <div key={p} className="rounded-xl border border-border p-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-medium">{name}</span>
                  {a?.status === "CONNECTED" ? <Badge tone="good">connected</Badge> : a?.status === "KIT_ONLY" ? <Badge tone="info">kits</Badge> : a?.status === "EXPIRED" || a?.status === "REVOKED" ? <Badge tone="bad">reconnect</Badge> : <Badge>not connected</Badge>}
                </div>
                {a?.displayName && <p className="mt-1 text-muted-foreground">{a.displayName}{a.followers ? ` · ${a.followers.toLocaleString()} followers` : ""}</p>}
                {a?.lastError && a.status !== "CONNECTED" && <p className="mt-1 text-xs text-red-700">{a.lastError}</p>}
                {p === "TIKTOK" && <p className="mt-1 text-xs text-muted-foreground">Photo posts go to your TikTok inbox; you add a sound and publish.</p>}
                {canEdit && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {sandboxPlatforms && !hasKeys(p) ? (
                      <RunButton run={actions.connectSandboxPlatform.bind(null, p)} label={a?.status === "CONNECTED" ? "Reconnect sandbox" : "Connect sandbox account"} />
                    ) : (
                      <a href={connectHref} className={buttonClass.small}>{a?.status === "CONNECTED" ? "Reconnect" : "Connect"}</a>
                    )}
                    {a?.status === "CONNECTED" && <ActionButton run={actions.disconnectPlatform.bind(null, p)} label="Disconnect" confirm={`Disconnect ${name}?`} />}
                    {a?.status !== "KIT_ONLY" && <ActionButton run={actions.setKitOnly.bind(null, p)} label="Use ready-to-post kits" />}
                  </div>
                )}
              </div>
            );
          })}
          <div className="rounded-xl border border-border p-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-medium">Telegram channel</span>
              {business.telegramChannelId ? <Badge tone="good">connected</Badge> : <Badge>not connected</Badge>}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">Connect it by making the bot an admin (see Telegram above).</p>
          </div>
        </div>
      </Card>

      <Card title="Café details" action={<span id="details" />}>
        <DetailsForm
          disabled={!canEdit}
          b={{
            name: business.name,
            language: business.language,
            address: business.address,
            reviewLink: business.reviewLink,
            avgSpendBirr: business.avgSpendCents / 100,
            latitude: business.latitude,
            longitude: business.longitude,
            privacyRegistered: business.privacyRegistered,
            hours: business.hours as Hours,
          }}
        />
      </Card>

      <Card title="How Buna works for you">
        <SettingsForm
          disabled={!canEdit}
          s={{
            autonomyLevel: business.autonomyLevel,
            loyaltyStampsGoal: business.loyaltyStampsGoal,
            loyaltyReward: business.loyaltyReward,
            holdoutPercent: business.holdoutPercent,
            winbackEnabled: business.winbackEnabled,
            birthdayEnabled: business.birthdayEnabled,
            tables: rules.tables ?? 8,
            maxPartySize: rules.maxPartySize ?? 8,
          }}
        />
      </Card>

      {business.isDemo && (
        <Card title="Demo clock (demo café only)">
          <p className="mb-3 text-sm text-muted-foreground">Moves this café&apos;s clock forward and runs the tick, so scheduled posts, the brief and the forecast happen on camera. Everything still goes through the same runtime and policy gate.</p>
          <div className="flex flex-wrap gap-2">
            <RunButton run={advanceDemoClock.bind(null, 60)} label="+1 hour" disabled={!canEdit} />
            <RunButton run={advanceDemoClock.bind(null, 6 * 60)} label="+6 hours" disabled={!canEdit} />
            <RunButton run={advanceDemoClock.bind(null, 24 * 60)} label="+1 day" disabled={!canEdit} />
            <RunButton run={advanceDemoClock.bind(null, 0)} label="Reset to real time" disabled={!canEdit} />
          </div>
        </Card>
      )}

      <Card title="Competitor watch">
        <p className="mb-3 text-sm text-muted-foreground">Name a few competitors&apos; public Telegram channels. Once a week the Scout sums up their offers and prices.</p>
        <ul className="mb-3 space-y-1 text-sm">
          {competitors.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              {c.name} <span className="text-muted-foreground">@{c.telegramHandle}</span>
              <ActionButton run={actions.removeCompetitor.bind(null, c.id)} label="Stop" disabled={!canEdit} />
            </li>
          ))}
        </ul>
        <CompetitorForm disabled={!canEdit} />
      </Card>
    </div>
  );
}
