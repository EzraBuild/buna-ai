"use server";

import { idSchema, parseInput, platformSchema } from "@/lib/validate";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/access";
import { randomToken } from "@/lib/crypto";
import { toCents } from "@/lib/money";
import { readMenu, createMenuImport, menuItemDraft } from "@/lib/agents/reader";
import { saveMenuImport } from "@/lib/telegram/jobs";
import { MissingConfigError } from "@/lib/env";
import { DeferError } from "@/lib/jobs/queue";
import { onMenuChanged } from "@/lib/runtime/menu-changes";

export type ActionResult = { ok: true; message?: string; importId?: string } | { ok: false; error: string };

function fail(e: unknown): ActionResult {
  if (e instanceof MissingConfigError) return { ok: false, error: e.message };
  if (e instanceof DeferError) return { ok: false, error: "Gemini is busy or the free limit is reached. Please try again in a few minutes." };
  if (e instanceof z.ZodError) return { ok: false, error: e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  return { ok: false, error: e instanceof Error ? e.message : String(e) };
}

/** Every action answers with a result the form can show, never an error screen (a viewer, a bad id, a race). */
async function attempt(run: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await run();
  } catch (e) {
    return fail(e);
  }
}

const detailsSchema = z.object({
  name: z.string().trim().min(2).max(60),
  language: z.enum(["en", "am"]),
  address: z.string().trim().max(200).optional(),
  reviewLink: z.union([z.literal(""), z.url()]).optional(),
  avgSpendBirr: z.coerce.number().min(1).max(100000),
  latitude: z.coerce.number().min(3).max(15),
  longitude: z.coerce.number().min(33).max(48),
  privacyRegistered: z.boolean(),
});

export async function saveDetails(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  try {
    const { business, tdb } = await requireOwner();
    const d = detailsSchema.parse({
      name: formData.get("name"),
      language: formData.get("language"),
      address: formData.get("address") ?? undefined,
      reviewLink: formData.get("reviewLink") ?? "",
      avgSpendBirr: formData.get("avgSpendBirr"),
      latitude: formData.get("latitude"),
      longitude: formData.get("longitude"),
      privacyRegistered: formData.get("privacyRegistered") === "on",
    });
    const days = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
    const hours: Record<string, { open: string; close: string } | null> = {};
    for (const day of days) {
      const open = String(formData.get(`${day}_open`) ?? "");
      const close = String(formData.get(`${day}_close`) ?? "");
      const closed = formData.get(`${day}_closed`) === "on";
      if (closed) hours[day] = null;
      else if (/^\d{2}:\d{2}$/.test(open) && /^\d{2}:\d{2}$/.test(close) && open < close) hours[day] = { open, close };
      else return { ok: false, error: `Check the opening hours for ${day}.` };
    }
    await tdb.business.update({
      where: { id: business.id },
      data: {
        name: d.name,
        language: d.language,
        address: d.address || null,
        reviewLink: d.reviewLink || null,
        avgSpendCents: toCents(d.avgSpendBirr),
        latitude: d.latitude,
        longitude: d.longitude,
        privacyRegistered: d.privacyRegistered,
        hours,
      },
    });
    revalidatePath("/app", "layout");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return fail(e);
  }
}

const settingsSchema = z.object({
  autonomyLevel: z.coerce.number().int().min(1).max(3),
  loyaltyStampsGoal: z.coerce.number().int().min(3).max(30),
  loyaltyReward: z.string().trim().min(3).max(80),
  holdoutPercent: z.coerce.number().int().min(0).max(30),
  winbackEnabled: z.boolean(),
  birthdayEnabled: z.boolean(),
  tables: z.coerce.number().int().min(1).max(100),
  maxPartySize: z.coerce.number().int().min(1).max(50),
});

export async function saveSettings(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  try {
    const { business, tdb } = await requireOwner();
    const s = settingsSchema.parse({
      autonomyLevel: formData.get("autonomyLevel"),
      loyaltyStampsGoal: formData.get("loyaltyStampsGoal"),
      loyaltyReward: formData.get("loyaltyReward"),
      holdoutPercent: formData.get("holdoutPercent"),
      winbackEnabled: formData.get("winbackEnabled") === "on",
      birthdayEnabled: formData.get("birthdayEnabled") === "on",
      tables: formData.get("tables"),
      maxPartySize: formData.get("maxPartySize"),
    });
    const rules = (business.tableRules ?? {}) as Record<string, unknown>;
    await tdb.business.update({
      where: { id: business.id },
      data: {
        autonomyLevel: s.autonomyLevel,
        loyaltyStampsGoal: s.loyaltyStampsGoal,
        loyaltyReward: s.loyaltyReward,
        holdoutPercent: s.holdoutPercent,
        winbackEnabled: s.winbackEnabled,
        birthdayEnabled: s.birthdayEnabled,
        tableRules: { ...rules, tables: s.tables, maxPartySize: s.maxPartySize },
        // Changing the level by hand resets the streak that suggests the next level.
        approvedStreak: s.autonomyLevel !== business.autonomyLevel ? 0 : business.approvedStreak,
      },
    });
    revalidatePath("/app/setup");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return fail(e);
  }
}

export async function uploadMenuPhoto(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  try {
    const { business } = await requireOwner();
    const file = formData.get("photo");
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a photo of your menu." };
    if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) return { ok: false, error: "The menu photo must be a JPEG, PNG, WebP or HEIC image." };
    if (file.size > 4 * 1024 * 1024) return { ok: false, error: "The photo is over 4 MB. Please send a smaller one." };
    const { aiMode } = await import("@/lib/ai/run");
    if (aiMode() === "offline") return { ok: false, error: "Reading a menu photo needs Gemini, and this deployment runs in offline AI mode. Paste the menu as text instead, or add GEMINI_API_KEY." };
    const data = new Uint8Array(await file.arrayBuffer());
    const row = await createMenuImport(business.id, "photo", () => readMenu({ businessId: business.id, image: { data, mediaType: file.type } }));
    revalidatePath("/app/setup");
    return { ok: true, importId: row.id, message: "Read the menu. Check the items below." };
  } catch (e) {
    return fail(e);
  }
}

export async function importMenuText(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  try {
    const { business } = await requireOwner();
    const parsed = z.string().trim().min(5, "Paste your menu first.").max(8000, "That's too long. Paste up to 8,000 characters.").safeParse(formData.get("text") ?? "");
    if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
    const text = parsed.data;
    const row = await createMenuImport(business.id, "text", () => readMenu({ businessId: business.id, text }));
    revalidatePath("/app/setup");
    return { ok: true, importId: row.id, message: "Read the menu. Check the items below." };
  } catch (e) {
    return fail(e);
  }
}

export async function saveImport(importId: string, itemsJson: string): Promise<ActionResult> {
  try {
    parseInput(z.tuple([idSchema, z.string().max(200_000)]), [importId, itemsJson]);
    const { business } = await requireOwner();
    const items = z.array(menuItemDraft).parse(JSON.parse(itemsJson));
    const missing = items.filter((i) => i.priceBirr === null || !(i.priceBirr > 0));
    if (missing.length) return { ok: false, error: `Add a price for: ${missing.map((m) => m.name).join(", ")}` };
    const saved = await saveMenuImport(business.id, importId, items.map((i) => ({ ...i, unclear: [] })));
    await onMenuChanged(business.id, null);
    revalidatePath("/app/setup");
    return { ok: true, message: `Saved ${saved} items.` };
  } catch (e) {
    return fail(e);
  }
}

export async function discardImport(importId: string): Promise<ActionResult> {
  return attempt(async () => {
    parseInput(idSchema, importId, "import");
    const { business, tdb } = await requireOwner();
    await tdb.menuImport.updateMany({ where: { id: importId, businessId: business.id }, data: { status: "FAILED", error: "Discarded by the owner" } });
    revalidatePath("/app/setup");
    return { ok: true };
  });
}

const itemSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(80),
  nameAm: z.string().trim().max(80).optional(),
  category: z.string().trim().min(2).max(30),
  priceBirr: z.coerce.number().positive().max(100000),
  costFloorBirr: z.coerce.number().min(0).max(100000),
  fastingFriendly: z.boolean(),
  available: z.boolean(),
  neverDiscount: z.boolean(),
  pinned: z.boolean(),
});

export async function saveMenuItem(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  try {
    const { business, tdb } = await requireOwner();
    const it = itemSchema.parse({
      id: formData.get("id") || undefined,
      name: formData.get("name"),
      nameAm: formData.get("nameAm") || undefined,
      category: formData.get("category"),
      priceBirr: formData.get("priceBirr"),
      costFloorBirr: formData.get("costFloorBirr"),
      fastingFriendly: formData.get("fastingFriendly") === "on",
      available: formData.get("available") === "on",
      neverDiscount: formData.get("neverDiscount") === "on",
      pinned: formData.get("pinned") === "on",
    });
    if (it.costFloorBirr > it.priceBirr) return { ok: false, error: "The cost floor can't be above the price." };
    const data = {
      name: it.name,
      nameAm: it.nameAm || null,
      category: it.category,
      priceCents: toCents(it.priceBirr),
      costFloorCents: toCents(it.costFloorBirr),
      fastingFriendly: it.fastingFriendly,
      available: it.available,
      neverDiscount: it.neverDiscount,
      pinned: it.pinned,
    };
    if (it.id) {
      const before = await tdb.menuItem.findFirst({ where: { id: it.id, businessId: business.id } });
      if (!before) return { ok: false, error: "Item not found." };
      await tdb.menuItem.update({ where: { id: it.id }, data });
      // A price change or sell-out pauses or regenerates everything that mentions the item.
      if (before.priceCents !== data.priceCents || before.available !== data.available || before.name !== data.name) {
        await onMenuChanged(business.id, it.id);
      }
    } else {
      await tdb.menuItem.create({ data: { ...data, businessId: business.id } });
    }
    revalidatePath("/app/setup");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteMenuItem(id: string): Promise<ActionResult> {
  return attempt(async () => {
    parseInput(idSchema, id, "menu item");
    const { business, tdb } = await requireOwner();
    const inUse = await tdb.campaign.count({ where: { businessId: business.id, status: { in: ["ACTIVE", "PENDING_APPROVAL"] }, offer: { path: ["itemId"], equals: id } } });
    if (inUse) return { ok: false, error: "This item is in a running offer. Mark it sold out instead." };
    await tdb.menuItem.deleteMany({ where: { id, businessId: business.id } });
    await onMenuChanged(business.id, id);
    revalidatePath("/app/setup");
    return { ok: true };
  });
}

export async function addVoiceExamples(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  try {
    const { business, tdb } = await requireOwner();
    const text = String(formData.get("posts") ?? "");
    const posts = text
      .split(/\n\s*\n/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 10)
      .slice(0, 20);
    if (posts.length === 0) return { ok: false, error: "Paste at least one past post (separate posts with a blank line)." };
    await tdb.voiceExample.createMany({
      data: posts.map((p) => ({ businessId: business.id, text: p.slice(0, 2000), language: /[ሀ-፿]/.test(p) ? ("am" as const) : ("en" as const), source: "PASTE" as const })),
    });
    revalidatePath("/app/setup");
    return { ok: true, message: `Added ${posts.length} example${posts.length === 1 ? "" : "s"}.` };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteVoiceExample(id: string): Promise<ActionResult> {
  return attempt(async () => {
    parseInput(idSchema, id, "example");
    const { business, tdb } = await requireOwner();
    await tdb.voiceExample.deleteMany({ where: { id, businessId: business.id } });
    revalidatePath("/app/setup");
    return { ok: true };
  });
}

export async function addStaff(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  try {
    const { business, tdb } = await requireOwner();
    const name = z.string().trim().min(1).max(60).parse(formData.get("name"));
    await tdb.member.create({ data: { businessId: business.id, role: "STAFF", name, linkToken: randomToken() } });
    revalidatePath("/app/setup");
    return { ok: true, message: `Added ${name}. Send them their link.` };
  } catch (e) {
    return fail(e);
  }
}

export async function removeMember(id: string): Promise<ActionResult> {
  return attempt(async () => {
    parseInput(idSchema, id, "member");
    const { business, member, tdb } = await requireOwner();
    if (id === member.id) return { ok: false, error: "You can't remove yourself." };
    await tdb.member.updateMany({ where: { id, businessId: business.id, role: "STAFF" }, data: { active: false } });
    revalidatePath("/app/setup");
    return { ok: true };
  });
}

/** A fresh link for the owner's own Telegram (e.g. after changing phones). */
export async function resetOwnerLink(): Promise<ActionResult> {
  return attempt(async () => {
    const { member, tdb } = await requireOwner();
    await tdb.member.update({ where: { id: member.id }, data: { linkToken: randomToken(), telegramUserId: null, linkedAt: null } });
    revalidatePath("/app/setup");
    return { ok: true, message: "New link created. Open it on the phone you'll use." };
  });
}

export async function addCompetitor(_: ActionResult | null, formData: FormData): Promise<ActionResult> {
  try {
    const { business, tdb } = await requireOwner();
    const name = z.string().trim().min(1).max(60).parse(formData.get("name"));
    const handle = z
      .string()
      .trim()
      .transform((h) => h.replace(/^https?:\/\/t\.me\/(s\/)?/, "").replace(/^@/, ""))
      .pipe(z.string().regex(/^[A-Za-z0-9_]{4,64}$/, "Use the channel's public username, e.g. @tomocacoffee"))
      .parse(formData.get("handle"));
    await tdb.competitor.create({ data: { businessId: business.id, name, telegramHandle: handle } });
    revalidatePath("/app/setup");
    return { ok: true, message: `Watching @${handle}.` };
  } catch (e) {
    return fail(e);
  }
}

export async function removeCompetitor(id: string): Promise<ActionResult> {
  return attempt(async () => {
    parseInput(idSchema, id, "competitor");
    const { business, tdb } = await requireOwner();
    await tdb.competitor.updateMany({ where: { id, businessId: business.id }, data: { active: false } });
    revalidatePath("/app/setup");
    return { ok: true };
  });
}

export async function disconnectPlatform(platform: "FACEBOOK" | "INSTAGRAM" | "TIKTOK"): Promise<ActionResult> {
  return attempt(async () => {
    parseInput(platformSchema, platform, "platform");
    const { business, tdb } = await requireOwner();
    await tdb.platformAccount.updateMany({
      where: { businessId: business.id, platform },
      data: { status: "DISCONNECTED", accessTokenEnc: null, refreshTokenEnc: null, lastError: "Disconnected by the owner" },
    });
    const { onPlatformLost } = await import("@/lib/runtime/menu-changes");
    await onPlatformLost(business.id, platform, "You disconnected it");
    revalidatePath("/app/setup");
    return { ok: true };
  });
}

export async function setKitOnly(platform: "FACEBOOK" | "INSTAGRAM" | "TIKTOK"): Promise<ActionResult> {
  return attempt(async () => {
    parseInput(platformSchema, platform, "platform");
    const { business, tdb } = await requireOwner();
    await tdb.platformAccount.upsert({
      where: { businessId_platform: { businessId: business.id, platform } },
      create: { businessId: business.id, platform, status: "KIT_ONLY", connectedAt: new Date() },
      update: { status: "KIT_ONLY", lastError: null },
    });
    revalidatePath("/app/setup");
    return { ok: true, message: "Posts for this platform will come to you as ready-to-post kits." };
  });
}

/** PLATFORM_SANDBOX=1 and no Meta/TikTok keys: connect a clearly labelled sandbox account so the flow works end to end. */
export async function connectSandboxPlatform(platform: "FACEBOOK" | "INSTAGRAM" | "TIKTOK"): Promise<ActionResult> {
  return attempt(async () => {
    parseInput(platformSchema, platform, "platform");
    const { business, tdb } = await requireOwner();
    if (process.env.PLATFORM_SANDBOX !== "1") return { ok: false, error: "Sandbox platforms are off." };
    const names = { FACEBOOK: `${business.name} (sandbox Page)`, INSTAGRAM: `@${business.slug.replace(/-/g, "_")}_sandbox`, TIKTOK: `${business.name} (sandbox TikTok)` };
    const followers = { FACEBOOK: 2400, INSTAGRAM: 1100, TIKTOK: 1500 };
    await tdb.platformAccount.upsert({
      where: { businessId_platform: { businessId: business.id, platform } },
      create: { businessId: business.id, platform, status: "CONNECTED", externalId: `sandbox-${platform.toLowerCase()}`, displayName: names[platform], followers: followers[platform], scopes: "sandbox", connectedAt: new Date() },
      update: { status: "CONNECTED", externalId: `sandbox-${platform.toLowerCase()}`, displayName: names[platform], followers: followers[platform], scopes: "sandbox", lastError: null, connectedAt: new Date() },
    });
    revalidatePath("/app/setup");
    return { ok: true, message: "Connected a sandbox account. Posts are published to the sandbox, not to the real platform." };
  });
}
