"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { createBusiness } from "@/lib/business";
import { chooseBusiness } from "@/lib/access";
import { randomToken } from "@/lib/crypto";

export async function createCafe(formData: FormData) {
  const user = await requireUser();
  const parsed = z.object({ name: z.string().trim().min(2).max(60), language: z.enum(["en", "am"]).catch("en") }).safeParse({ name: formData.get("name"), language: formData.get("language") });
  if (!parsed.success) redirect(formData.get("new") === "1" ? "/welcome?new=1&error=name" : "/welcome?error=name");
  const { name, language } = parsed.data;
  const business = await createBusiness({ name, ownerName: user.name, userId: user.id, language });
  await chooseBusiness(business.id);
  redirect("/app/setup");
}

export async function exploreDemo() {
  const user = await requireUser();
  const demo = await db.business.findFirst({ where: { isDemo: true }, orderBy: { createdAt: "asc" } });
  if (!demo) redirect("/welcome?error=nodemo");
  const existing = await db.member.findFirst({ where: { businessId: demo.id, userId: user.id } });
  if (!existing) {
    await db.member.create({ data: { businessId: demo.id, role: "VIEWER", name: user.name, userId: user.id, linkToken: randomToken() } });
  } else if (!existing.active && existing.role === "VIEWER") {
    // A seat that was switched off comes back; otherwise the visitor would bounce between here and /welcome.
    await db.member.update({ where: { id: existing.id }, data: { active: true } });
  }
  await chooseBusiness(demo.id);
  redirect("/app");
}
