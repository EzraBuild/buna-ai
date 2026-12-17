"use server";

import { idSchema, parseInput } from "@/lib/validate";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireOwner } from "@/lib/access";
import { decideApproval } from "@/lib/runtime/approvals";
import { approvePosts, skipPosts, applyOwnerEdit } from "@/lib/content/review";
import { decideBooking } from "@/lib/customers/bookings";
import { sendMessage } from "@/lib/telegram/api";
import { logMessage } from "@/lib/customers/conversations";
import { t } from "@/lib/telegram/messages";
import { dbDate } from "@/lib/time";
import { toCents } from "@/lib/money";

/** Dashboard actions. Each checks the owner and that the object belongs to their business. */

export type Result = { ok: true; message?: string } | { ok: false; error: string };

const err = (e: unknown): Result => ({ ok: false, error: e instanceof Error ? e.message : String(e) });

export async function decide(approvalId: string, decision: "approve" | "reject"): Promise<Result> {
  try {
    parseInput(z.tuple([idSchema, z.enum(["approve", "reject"])]), [approvalId, decision]);
    const { user, business, tdb } = await requireOwner();
    const a = await tdb.approval.findUnique({ where: { id: approvalId } });
    if (!a || a.businessId !== business.id) return { ok: false, error: "Not found." };
    const r = await decideApproval(approvalId, decision, { userId: user.id });
    revalidatePath("/app", "layout");
    return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
  } catch (e) {
    return err(e);
  }
}

export async function postDecision(groupId: string, action: "approve" | "skip"): Promise<Result> {
  try {
    parseInput(z.tuple([idSchema, z.enum(["approve", "skip"])]), [groupId, action]);
    const { business } = await requireOwner();
    const n = action === "approve" ? await approvePosts(business, groupId) : await skipPosts(business, groupId);
    revalidatePath("/app", "layout");
    return n ? { ok: true, message: action === "approve" ? "Approved." : "Skipped." } : { ok: false, error: "Already handled." };
  } catch (e) {
    return err(e);
  }
}

export async function editPost(groupId: string, text: string): Promise<Result> {
  try {
    parseInput(idSchema, groupId, "post");
    const { business } = await requireOwner();
    const r = await applyOwnerEdit(business, groupId, z.string().trim().min(5).max(2000).parse(text));
    revalidatePath("/app/studio");
    return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
  } catch (e) {
    return err(e);
  }
}

export async function booking(bookingId: string, confirm: boolean): Promise<Result> {
  try {
    parseInput(z.tuple([idSchema, z.boolean()]), [bookingId, confirm]);
    const { business } = await requireOwner();
    const result = await decideBooking(business, bookingId, confirm);
    revalidatePath("/app/customers");
    return result.ok ? { ok: true, message: result.message } : { ok: false, error: result.message };
  } catch (e) {
    return err(e);
  }
}

export async function replyToCustomer(conversationId: string, text: string): Promise<Result> {
  try {
    parseInput(idSchema, conversationId, "conversation");
    const { business, tdb } = await requireOwner();
    const conv = await tdb.conversation.findUnique({ where: { id: conversationId }, include: { customer: true } });
    if (!conv || conv.businessId !== business.id || !conv.customer) return { ok: false, error: "Not found." };
    const body = z.string().trim().min(1).max(2000).parse(text);
    await sendMessage(conv.customer.telegramUserId, `${t(conv.customer.language, "ownerReplyPrefix", { cafe: business.name })}${body}`);
    await logMessage(business, conv.id, "owner", body);
    await tdb.conversation.update({ where: { id: conv.id }, data: { status: "OPEN" } });
    revalidatePath("/app/customers");
    return { ok: true, message: "Sent." };
  } catch (e) {
    return err(e);
  }
}

export async function closeConversation(conversationId: string): Promise<Result> {
  try {
    parseInput(idSchema, conversationId, "conversation");
    const { business, tdb } = await requireOwner();
    await tdb.conversation.updateMany({ where: { id: conversationId, businessId: business.id }, data: { status: "CLOSED" } });
    revalidatePath("/app/customers");
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

export async function saveDailyStat(_: Result | null, formData: FormData): Promise<Result> {
  try {
    const { business, tdb } = await requireOwner();
    const d = z
      .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), customers: z.coerce.number().int().min(0).max(100000), salesBirr: z.union([z.literal(""), z.coerce.number().min(0)]).optional() })
      .parse({ date: formData.get("date"), customers: formData.get("customers"), salesBirr: formData.get("salesBirr") ?? "" });
    const salesCents = d.salesBirr === "" || d.salesBirr === undefined ? null : toCents(d.salesBirr);
    await tdb.dailyStat.upsert({
      where: { businessId_date: { businessId: business.id, date: dbDate(d.date) } },
      create: { businessId: business.id, date: dbDate(d.date), customers: d.customers, salesCents },
      update: { customers: d.customers, salesCents },
    });
    revalidatePath("/app/results");
    return { ok: true, message: "Saved." };
  } catch (e) {
    return err(e);
  }
}

export async function toggleLearning(id: string, active: boolean): Promise<Result> {
  try {
    parseInput(z.tuple([idSchema, z.boolean()]), [id, active]);
    const { business, tdb } = await requireOwner();
    await tdb.learning.updateMany({ where: { id, businessId: business.id }, data: { active, correctedByOwner: true } });
    revalidatePath("/app/results");
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** Dismisses the notifications the owner is looking at, by id: one that arrived since stays. */
export async function dismissAlerts(ids: string[]): Promise<Result> {
  try {
    parseInput(z.array(idSchema).min(1).max(100), ids, "notification");
    const { business, tdb } = await requireOwner();
    await tdb.alert.updateMany({ where: { id: { in: ids }, businessId: business.id, resolvedAt: null }, data: { resolvedAt: new Date() } });
    revalidatePath("/app", "layout"); // the bell is in the header of every screen
    return { ok: true };
  } catch (e) {
    return err(e);
  }
}

/** Demo café only: move the café's clock forward and run the tick, so a day can pass on camera. */
export async function advanceDemoClock(minutes: number): Promise<Result> {
  try {
    parseInput(z.number().int().min(-60 * 24 * 60).max(7 * 24 * 60), minutes, "minutes");
    const { business, tdb } = await requireOwner();
    if (!business.isDemo) return { ok: false, error: "The demo clock only works on the demo café." };
    const step = Math.max(-60 * 24 * 60, Math.min(7 * 24 * 60, Math.round(minutes)));
    const b = await tdb.business.update({ where: { id: business.id }, data: { clockOffsetMinutes: step === 0 ? 0 : business.clockOffsetMinutes + step } });
    const { scheduleDuties } = await import("@/lib/runtime/duties");
    const { drain } = await import("@/lib/jobs/runner");
    await scheduleDuties(b);
    const r = await drain({ maxMs: 25_000, workerId: "demo-clock" });
    revalidatePath("/app", "layout");
    return { ok: true, message: `${step === 0 ? "Clock reset" : "Moved forward"}; ran ${r.ran} jobs.` };
  } catch (e) {
    return err(e);
  }
}

export async function switchBusiness(businessId: string): Promise<Result> {
  parseInput(idSchema, businessId, "café");
  const { requireUser } = await import("@/lib/auth");
  const { chooseBusiness } = await import("@/lib/access");
  const user = await requireUser();
  const m = await db.member.findFirst({ where: { userId: user.id, businessId, active: true } }); // the user's own memberships, across cafés
  if (!m) return { ok: false, error: "Not a member of that café." };
  await chooseBusiness(businessId);
  revalidatePath("/app", "layout");
  return { ok: true };
}
