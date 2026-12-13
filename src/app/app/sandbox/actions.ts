"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireOwner } from "@/lib/access";
import { handleUpdate } from "@/lib/telegram/router";
import { drain } from "@/lib/jobs/runner";
import { isSandbox, recordInbound, SANDBOX_CHANNEL_ID, SANDBOX_PERSONAS } from "@/lib/telegram/sandbox";

export type Persona = "owner" | "staff" | "customer";
type Result = { ok: true } | { ok: false; error: string };

let updateSeq = 0;
const updateId = () => (Date.now() % 100_000_000) * 100 + (updateSeq++ % 100);

async function guard() {
  if (!isSandbox()) throw new Error("The Telegram sandbox is off (a real bot token is configured).");
  return requireOwner();
}

async function personaId(persona: Persona, customerId?: number): Promise<number> {
  return persona === "customer" ? (customerId ?? SANDBOX_PERSONAS.customer.id) : SANDBOX_PERSONAS[persona].id;
}

async function runQueued() {
  await drain({ maxMs: 45_000, workerId: "sandbox" });
}

/** Link the sandbox owner and staff phones to this café, and make the bot an admin of the sandbox channel. */
export async function setupSandbox(): Promise<Result> {
  try {
    const { business } = await guard();
    const owner = await db.member.findFirstOrThrow({ where: { businessId: business.id, role: "OWNER" }, orderBy: { createdAt: "asc" } });
    await db.member.updateMany({ where: { telegramUserId: { in: [String(SANDBOX_PERSONAS.owner.id), String(SANDBOX_PERSONAS.staff.id)] }, NOT: { businessId: business.id } }, data: { telegramUserId: null } });
    if (owner.telegramUserId !== String(SANDBOX_PERSONAS.owner.id)) {
      await db.member.update({ where: { id: owner.id }, data: { telegramUserId: null } });
      await handleUpdate({ update_id: updateId(), message: { message_id: 1, date: 0, chat: { id: SANDBOX_PERSONAS.owner.id, type: "private" }, from: { id: SANDBOX_PERSONAS.owner.id, first_name: "Owner" }, text: `/start own_${owner.linkToken}` } });
    }
    let staff = await db.member.findFirst({ where: { businessId: business.id, role: "STAFF", active: true } });
    if (!staff) {
      const { randomToken } = await import("@/lib/crypto");
      staff = await db.member.create({ data: { businessId: business.id, role: "STAFF", name: "Hanna", linkToken: randomToken() } });
    }
    if (staff.telegramUserId !== String(SANDBOX_PERSONAS.staff.id)) {
      await db.member.update({ where: { id: staff.id }, data: { telegramUserId: null } });
      await handleUpdate({ update_id: updateId(), message: { message_id: 1, date: 0, chat: { id: SANDBOX_PERSONAS.staff.id, type: "private" }, from: { id: SANDBOX_PERSONAS.staff.id, first_name: "Hanna" }, text: `/start stf_${staff.linkToken}` } });
    }
    if (business.telegramChannelId !== SANDBOX_CHANNEL_ID) {
      await handleUpdate({
        update_id: updateId(),
        my_chat_member: { chat: { id: Number(SANDBOX_CHANNEL_ID), type: "channel", title: `${business.name} (sandbox channel)` }, from: { id: SANDBOX_PERSONAS.owner.id }, date: 0, old_chat_member: { status: "left" }, new_chat_member: { status: "administrator", can_post_messages: true } },
      });
    }
    await db.business.update({ where: { id: business.id }, data: { setupCompletedAt: business.setupCompletedAt ?? new Date() } });
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

const personaSchema = z.enum(["owner", "staff", "customer"]);

export async function sandboxSend(persona: Persona, text: string, customerId?: number): Promise<Result> {
  try {
    await guard();
    z.tuple([personaSchema, z.string().max(4000), z.number().int().positive().optional()]).parse([persona, text, customerId]);
    const id = await personaId(persona, customerId);
    const body = text.trim().slice(0, 2000);
    if (!body) return { ok: false, error: "Type a message first." };
    await recordInbound(String(id), persona, body);
    await handleUpdate({ update_id: updateId(), message: { message_id: updateId(), date: Math.floor(Date.now() / 1000), chat: { id, type: "private" }, from: { id, first_name: persona === "customer" ? `Selam ${String(id).slice(-2)}` : persona === "staff" ? "Hanna" : "Owner", language_code: /[ሀ-፿]/.test(body) ? "am" : "en" }, text: body } });
    await runQueued();
    revalidatePath("/app/sandbox");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function sandboxTap(persona: Persona, data: string, messageId: number, customerId?: number): Promise<Result> {
  try {
    await guard();
    z.tuple([personaSchema, z.string().max(64), z.number().int(), z.number().int().positive().optional()]).parse([persona, data, messageId, customerId]);
    const id = await personaId(persona, customerId);
    await handleUpdate({ update_id: updateId(), callback_query: { id: String(updateId()), from: { id, first_name: persona }, data, message: { message_id: messageId, date: 0, chat: { id, type: "private" } } } });
    await runQueued();
    revalidatePath("/app/sandbox");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Run the scheduler once (what cron-job.org does every 5 minutes in production). */
export async function sandboxTick(): Promise<Result> {
  try {
    const { business } = await guard();
    const { scheduleDuties } = await import("@/lib/runtime/duties");
    await scheduleDuties(business);
    await runQueued();
    revalidatePath("/app", "layout");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * The sandbox is one set of pretend phones per deployment (the personas and the channel have fixed chat
 * ids, whatever the café), so clearing it clears those chats for everyone. It's off in production.
 */
export async function clearSandbox(): Promise<Result> {
  try {
    await guard();
    await db.sandboxMessage.deleteMany({});
    revalidatePath("/app/sandbox");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
