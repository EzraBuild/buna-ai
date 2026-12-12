"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { createBusiness } from "@/lib/business";
import { chooseBusiness } from "@/lib/access";
import { randomToken } from "@/lib/crypto";

export async function createCafe(formData: FormData) {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const language = formData.get("language") === "am" ? "am" : "en";
  if (name.length < 2 || name.length > 60) redirect("/welcome?error=name");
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
  }
  await chooseBusiness(demo.id);
  redirect("/app");
}
