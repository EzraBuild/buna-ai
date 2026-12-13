import { requireAccess } from "@/lib/access";
import { env } from "@/lib/env";
import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { Badge, Corners, Notice, PageHeader, buttonClass } from "@/components/base";
import { Drawer } from "@/components/drawer";
import { PlatformGlyph } from "@/components/platform-glyph";
import { ThemePicker } from "@/components/theme";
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

export const metadata = { title: "Setup" };

type Hours = Record<string, { open: string; close: string } | null>;

/** One setup step: a card on the page that opens its form in the drawer. */
function Step({ n, id, title, status, done, optional, width, open, children }: { n: number; id: string; title: string; status: string; done: boolean; optional?: boolean; width?: string; open?: boolean; children: ReactNode }) {
  return (
    <Drawer
      hash={id}
      defaultOpen={open}
      title={title}
      description={status}
      width={width ?? "max-w-3xl"}
      triggerClassName="group relative flex h-full min-h-36 w-full cursor-pointer flex-col border border-line bg-card p-5 text-left transition-colors hover:border-foreground/40 hover:bg-accent/40"
      trigger={
        <>
          <Corners />
          <span className="flex items-center justify-between gap-2">
            <span className="font-mono text-[12px] text-muted-foreground">{String(n).padStart(2, "0")}</span>
            {done ? (
              <span className="inline-flex items-center gap-1 text-[12px] text-good">
                <Check className="size-3.5" aria-hidden /> Done
              </span>
            ) : (
              <span className="text-[12px] text-muted-foreground">{optional ? "Optional" : "To do"}</span>
            )}
          </span>
          <span className="mt-3 text-[16px] font-semibold tracking-tight">{title}</span>
          <span className="mt-1 text-[13px] leading-snug text-muted-foreground">{status}</span>
          <span className="mt-auto pt-4 text-[13px] text-muted-foreground transition-colors group-hover:text-foreground">{done ? "Review" : "Set up"} →</span>
        </>
      }
    >
      <div className="space-y-4 p-6 text-sm">{children}</div>
    </Drawer>
  );
}

export default async function SetupPage({ searchParams }: { searchParams: Promise<{ import?: string; connected?: string; error?: string }> }) {
  const { business, member, canEdit, tdb } = await requireAccess();
  const sp = await searchParams;
  const [members, menu, voice, accounts, competitors, pendingImport] = await Promise.all([
    tdb.member.findMany({ where: { businessId: business.id, active: true, role: { in: ["OWNER", "STAFF"] } }, orderBy: [{ role: "asc" }, { createdAt: "asc" }] }),
    tdb.menuItem.findMany({ where: { businessId: business.id }, orderBy: [{ category: "asc" }, { name: "asc" }] }),
    tdb.voiceExample.findMany({ where: { businessId: business.id }, orderBy: { createdAt: "desc" }, take: 30 }),
    tdb.platformAccount.findMany({ where: { businessId: business.id } }),
    tdb.competitor.findMany({ where: { businessId: business.id, active: true } }),
    sp.import
      ? tdb.menuImport.findFirst({ where: { id: sp.import, businessId: business.id, status: "READY" } })
      : tdb.menuImport.findFirst({ where: { businessId: business.id, status: "READY" }, orderBy: { createdAt: "desc" } }),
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
      <PageHeader title="Setup" subtitle={`${checklist.filter((c) => c.done).length} of ${checklist.length} done · about 10 minutes, then you run Buna from Telegram`} info="Each card sets up one thing. Click it to open the form on the right. Buna only uses prices from your menu, and only messages people who opted in." />
      {!canEdit && <Notice tone="warn">You&apos;re viewing the demo café read-only.</Notice>}
      {sp.connected && <Notice tone="good">{sp.connected} connected.</Notice>}
      {sp.error && <Notice tone="bad">{sp.error}</Notice>}

      <section aria-label="Setup steps" className="grid items-stretch gap-5 sm:grid-cols-2 xl:grid-cols-4">
        <Step n={1} id="menu" title="Menu" width="max-w-5xl" open={Boolean(sp.import && pendingImport)} done={menu.length > 0 && menu.some((m) => m.costFloorCents > 0)} status={menu.length ? `${menu.length} items · ${menu.filter((m) => m.costFloorCents > 0).length} with a cost floor` : "Photograph or paste your menu. Buna never invents a price."}>
        <div className="space-y-5">
          {pendingImport && (
            <ImportReview key={pendingImport.id} importId={pendingImport.id} items={(pendingImport.items ?? []) as unknown as MenuItemDraft[]} disabled={!canEdit} />
          )}
          <div className="grid gap-5 sm:grid-cols-2">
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
        </Step>
        <Step n={2} id="telegram" title="Telegram" done={Boolean(owner?.telegramUserId && business.telegramChannelId && staff.some((x) => x.telegramUserId))} status={[owner?.telegramUserId ? "You're linked" : "Link your Telegram", business.telegramChannelId ? "channel connected" : "add the bot to your channel", `${staff.filter((x) => x.telegramUserId).length} staff linked`].join(" · ")}>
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
        </Step>
        <Step n={3} id="platforms" title="Platforms" done={connectedCount >= 2} status={`${connectedCount} connected · Facebook, Instagram, TikTok and your Telegram channel`}>
        <p className="text-muted-foreground">Each platform gets its own version of a post and its own tracked link. A platform you don&apos;t connect can still get ready-to-post kits.</p>
        <ul className="divide-y divide-line border border-line">
          {(["FACEBOOK", "INSTAGRAM", "TIKTOK"] as const).map((p) => {
            const a = acct(p);
            const name = p === "TIKTOK" ? "TikTok" : p.charAt(0) + p.slice(1).toLowerCase();
            const connectHref = p === "TIKTOK" ? "/api/connect/tiktok" : "/api/connect/meta";
            const connected = a?.status === "CONNECTED";
            const what = p === "FACEBOOK" ? "Posts to your Page" : p === "INSTAGRAM" ? "Feed posts with the Designer's images" : "Photo posts go to your TikTok inbox; you add a sound and publish";
            return (
              <li key={p} className="flex flex-wrap items-center gap-4 px-4 py-4">
                <span className="grid size-10 shrink-0 place-items-center border border-line bg-background">
                  <PlatformGlyph platform={p} className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{name}</span>
                    {connected ? <Badge tone="good">connected</Badge> : a?.status === "KIT_ONLY" ? <Badge tone="info">ready-to-post kits</Badge> : a?.status === "EXPIRED" || a?.status === "REVOKED" ? <Badge tone="bad">reconnect</Badge> : <Badge>not connected</Badge>}
                  </div>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">{a?.displayName ? `${a.displayName}${a.followers ? ` · ${a.followers.toLocaleString()} followers` : ""}` : what}</p>
                  {a?.lastError && !connected && <p className="mt-0.5 text-[12px] text-bad">{a.lastError}</p>}
                </div>
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    {sandboxPlatforms && !hasKeys(p) ? (
                      <RunButton run={actions.connectSandboxPlatform.bind(null, p)} label={connected ? "Reconnect" : "Connect"} className={connected ? buttonClass.secondary : buttonClass.primary} />
                    ) : (
                      <a href={connectHref} className={connected ? buttonClass.secondary : buttonClass.primary}>
                        {connected ? "Reconnect" : "Connect"}
                      </a>
                    )}
                    {connected && <ActionButton run={actions.disconnectPlatform.bind(null, p)} label="Disconnect" confirm={`Disconnect ${name}?`} className={buttonClass.secondary} />}
                    {!connected && a?.status !== "KIT_ONLY" && <ActionButton run={actions.setKitOnly.bind(null, p)} label="Use kits" className={buttonClass.secondary} />}
                  </div>
                )}
              </li>
            );
          })}
          <li className="flex flex-wrap items-center gap-4 px-4 py-4">
            <span className="grid size-10 shrink-0 place-items-center border border-line bg-background">
              <PlatformGlyph platform="TELEGRAM" className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Telegram channel</span>
                {business.telegramChannelId ? <Badge tone="good">connected</Badge> : <Badge>not connected</Badge>}
              </div>
              <p className="mt-0.5 text-[13px] text-muted-foreground">{business.telegramChannelTitle ?? "Make the bot an admin of your channel"}</p>
            </div>
            <a href="#telegram" className={buttonClass.secondary}>
              Telegram setup
            </a>
          </li>
        </ul>
        </Step>
        <Step n={4} id="voice" title="Your voice" done={voice.length >= 3} status={voice.length ? `${voice.length} past posts and edits` : "Paste a few past posts so the Copywriter learns your tone"}>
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
        </Step>
        <Step n={5} id="details" title="Café details" done={Boolean(business.reviewLink) && business.privacyRegistered} status={[business.address ?? "Address, hours", business.reviewLink ? "review link set" : "no review link"].join(" · ")}>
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
        </Step>
        <Step n={6} id="settings" title="How Buna works" done status={`Autonomy level ${business.autonomyLevel} · loyalty after ${business.loyaltyStampsGoal} stamps`}>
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
        </Step>
        <Step n={7} id="competitors" title="Competitor watch" optional done={competitors.length > 0} status={competitors.length ? `${competitors.length} channels watched weekly` : "Name a few competitors' public Telegram channels"}>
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
        </Step>
        <Step n={8} id="appearance" title="Appearance" optional done={false} status="Light or dark, and 42 colour themes from tweakcn">
          <ThemePicker />
        </Step>
        {business.isDemo && (
          <Step n={9} id="demo-clock" title="Demo clock" optional done={false} status="Move this café's clock forward to see posts, the brief and the forecast happen">
          <p className="mb-3 text-sm text-muted-foreground">Moves this café&apos;s clock forward and runs the tick, so scheduled posts, the brief and the forecast happen on camera. Everything still goes through the same runtime and policy gate.</p>
          <div className="flex flex-wrap gap-2">
            <RunButton run={advanceDemoClock.bind(null, 60)} label="+1 hour" disabled={!canEdit} />
            <RunButton run={advanceDemoClock.bind(null, 6 * 60)} label="+6 hours" disabled={!canEdit} />
            <RunButton run={advanceDemoClock.bind(null, 24 * 60)} label="+1 day" disabled={!canEdit} />
            <RunButton run={advanceDemoClock.bind(null, 0)} label="Reset to real time" disabled={!canEdit} />
          </div>
          </Step>
        )}
      </section>
    </div>
  );
}
