import { db } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import type { Business } from "@/generated/prisma/client";

export const DEFAULT_HOURS = {
  mon: { open: "07:00", close: "21:00" },
  tue: { open: "07:00", close: "21:00" },
  wed: { open: "07:00", close: "21:00" },
  thu: { open: "07:00", close: "21:00" },
  fri: { open: "07:00", close: "21:00" },
  sat: { open: "08:00", close: "22:00" },
  sun: { open: "08:00", close: "20:00" },
};

export const DEFAULT_TABLE_RULES = { tables: 8, maxPartySize: 8, bookingOpen: "08:00", bookingClose: "20:00", minNoticeMinutes: 60 };

export const DEFAULT_BRAND = { primary: "#6B3E26", secondary: "#F4E9DC", accent: "#D9A441", logoText: "" };

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40) || "cafe"
  );
}

async function uniqueSlug(base: string): Promise<string> {
  let slug = base;
  for (let i = 2; await db.business.findUnique({ where: { slug } }); i++) slug = `${base}-${i}`;
  return slug;
}

/** Default Thompson-sampling priors: sensible starting beliefs, e.g. offers on slow afternoons. */
export const DEFAULT_ARMS: { dimension: "PLATFORM" | "TIME_SLOT" | "POST_TYPE" | "OFFER_TYPE"; option: string; shape: number; rate: number }[] = [
  { dimension: "PLATFORM", option: "FACEBOOK", shape: 2, rate: 1 },
  { dimension: "PLATFORM", option: "INSTAGRAM", shape: 2, rate: 1 },
  { dimension: "PLATFORM", option: "TIKTOK", shape: 2, rate: 1 },
  { dimension: "PLATFORM", option: "TELEGRAM", shape: 2, rate: 1 },
  { dimension: "TIME_SLOT", option: "MORNING", shape: 2, rate: 1 },
  { dimension: "TIME_SLOT", option: "MIDDAY", shape: 2, rate: 1 },
  { dimension: "TIME_SLOT", option: "AFTERNOON", shape: 2.5, rate: 1 },
  { dimension: "TIME_SLOT", option: "EVENING", shape: 1.5, rate: 1 },
  { dimension: "POST_TYPE", option: "OFFER", shape: 2.5, rate: 1 },
  { dimension: "POST_TYPE", option: "NEW_ITEM", shape: 2, rate: 1 },
  { dimension: "POST_TYPE", option: "FASTING", shape: 2, rate: 1 },
  { dimension: "POST_TYPE", option: "BEHIND_THE_SCENES", shape: 1.5, rate: 1 },
  { dimension: "POST_TYPE", option: "EVENT", shape: 1.5, rate: 1 },
  { dimension: "OFFER_TYPE", option: "TWO_FOR_ONE", shape: 2.5, rate: 1 },
  { dimension: "OFFER_TYPE", option: "DISCOUNT", shape: 2, rate: 1 },
  { dimension: "OFFER_TYPE", option: "FREE_ADDON", shape: 2, rate: 1 },
];

export async function createBusiness(input: { name: string; ownerName: string; userId?: string | null; language?: "en" | "am"; isDemo?: boolean; slug?: string }): Promise<Business> {
  const slug = input.slug ?? (await uniqueSlug(slugify(input.name)));
  const business = await db.business.create({
    data: {
      name: input.name,
      slug,
      language: input.language ?? "en",
      hours: DEFAULT_HOURS,
      tableRules: DEFAULT_TABLE_RULES,
      brand: { ...DEFAULT_BRAND, logoText: input.name },
      isDemo: input.isDemo ?? false,
      members: { create: { role: "OWNER", name: input.ownerName, userId: input.userId ?? null, linkToken: randomToken() } },
      arms: { createMany: { data: DEFAULT_ARMS } },
    },
  });
  return business;
}
