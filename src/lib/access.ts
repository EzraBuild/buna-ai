import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { tenantDb, type TenantDb } from "@/lib/tenant";
import { requireUser, type SessionUser } from "@/lib/auth";
import { env } from "@/lib/env";
import { randomToken } from "@/lib/crypto";
import type { Business, Member } from "@/generated/prisma/client";

/**
 * The owner signs in with Google and sees only their own business. Every dashboard
 * query is scoped by the business id returned here.
 */
/** `tdb` is the database client scoped to this café (src/lib/tenant.ts): pages and actions use it, never the global client. */
export type Access = { user: SessionUser; business: Business; member: Member; canEdit: boolean; tdb: TenantDb };

const BIZ_COOKIE = "buna_biz";

async function demoOwnerAttach(user: SessionUser): Promise<void> {
  const allowed = (env().DEMO_OWNER_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (!allowed.includes(user.email.toLowerCase())) return;
  const demo = await db.business.findFirst({ where: { isDemo: true }, orderBy: { createdAt: "asc" } });
  if (!demo) return;
  // Claim the seeded owner seat if it has no sign-in yet, else add one.
  const seat = await db.member.findFirst({ where: { businessId: demo.id, role: "OWNER", userId: null } });
  if (seat) await db.member.update({ where: { id: seat.id }, data: { userId: user.id } });
  else await db.member.create({ data: { businessId: demo.id, role: "OWNER", name: user.name, userId: user.id, linkToken: randomToken() } });
}

export async function getAccess(): Promise<Access | null> {
  const user = await requireUser();
  let memberships = await db.member.findMany({
    where: { userId: user.id, active: true, role: { in: ["OWNER", "VIEWER"] } },
    include: { business: true },
    orderBy: [{ role: "asc" }, { createdAt: "asc" }],
  });
  if (memberships.length === 0) {
    await demoOwnerAttach(user);
    memberships = await db.member.findMany({
      where: { userId: user.id, active: true, role: { in: ["OWNER", "VIEWER"] } },
      include: { business: true },
      orderBy: [{ role: "asc" }, { createdAt: "asc" }],
    });
  }
  if (memberships.length === 0) return null;
  const preferred = (await cookies()).get(BIZ_COOKIE)?.value;
  const chosen = memberships.find((m) => m.businessId === preferred) ?? memberships[0];
  const { business, ...member } = chosen;
  return { user, business, member, canEdit: member.role === "OWNER", tdb: tenantDb(business.id) };
}

/** For pages: the current business, or the welcome page if the user has none. */
export async function requireAccess(): Promise<Access> {
  const access = await getAccess();
  if (!access) redirect("/welcome");
  return access;
}

/** For server actions that change anything: owners only. */
export async function requireOwner(): Promise<Access> {
  const access = await requireAccess();
  if (!access.canEdit) throw new Error("This is a read-only view of the demo café. Sign in as its owner to make changes.");
  return access;
}

export async function listMemberships(userId: string) {
  return db.member.findMany({ where: { userId, active: true, role: { in: ["OWNER", "VIEWER"] } }, include: { business: true } });
}

export async function chooseBusiness(businessId: string) {
  (await cookies()).set(BIZ_COOKIE, businessId, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
}
