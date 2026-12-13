import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { handleUpdate } from "@/lib/telegram/router";
import { hasDb, makeCafe, resetDb, tgRecorder } from "./helpers";

const msg = (from: number, text: string, id = 1) => ({ update_id: id, message: { message_id: id, date: 0, chat: { id: from, type: "private" }, from: { id: from, first_name: "Abebe" }, text } });

describe.skipIf(!hasDb)("Telegram linking", () => {
  beforeEach(async () => {
    await resetDb();
    tgRecorder().clear();
  });

  it("links the owner from their deep link, once", async () => {
    const cafe = await makeCafe();
    const owner = await db.member.findFirstOrThrow({ where: { businessId: cafe.id, role: "OWNER" } });
    await db.member.update({ where: { id: owner.id }, data: { telegramUserId: null } });
    await db.business.update({ where: { id: cafe.id }, data: { setupCompletedAt: null } });
    await handleUpdate(msg(777, `/start own_${owner.linkToken}`));
    expect((await db.member.findUniqueOrThrow({ where: { id: owner.id } })).telegramUserId).toBe("777");
    expect(tgRecorder().textsTo(777)[0]).toContain("linked as the owner");
    // The linked owner's café joins the scheduler's daily duties.
    expect((await db.business.findUniqueOrThrow({ where: { id: cafe.id } })).setupCompletedAt).not.toBeNull();
    // Someone else using the same link is refused.
    await handleUpdate(msg(888, `/start own_${owner.linkToken}`, 2));
    expect(tgRecorder().textsTo(888)[0]).toContain("already been used");
    expect((await db.member.findUniqueOrThrow({ where: { id: owner.id } })).telegramUserId).toBe("777");
  });

  it("refuses a staff token used as an owner link", async () => {
    const cafe = await makeCafe();
    const staff = await db.member.findFirstOrThrow({ where: { businessId: cafe.id, role: "STAFF" } });
    await handleUpdate(msg(999, `/start own_${staff.linkToken}`));
    expect(tgRecorder().textsTo(999)[0]).toContain("isn't valid");
  });

  it("linking staff doesn't put the café on the scheduler", async () => {
    const cafe = await makeCafe();
    const staff = await db.member.findFirstOrThrow({ where: { businessId: cafe.id, role: "STAFF" } });
    await db.member.update({ where: { id: staff.id }, data: { telegramUserId: null } });
    await db.business.update({ where: { id: cafe.id }, data: { setupCompletedAt: null } });
    await handleUpdate(msg(999, `/start stf_${staff.linkToken}`));
    expect((await db.member.findUniqueOrThrow({ where: { id: staff.id } })).telegramUserId).toBe("999");
    expect((await db.business.findUniqueOrThrow({ where: { id: cafe.id } })).setupCompletedAt).toBeNull();
  });

  it("connects the channel only when a linked owner adds the bot as an admin who can post", async () => {
    const cafe = await makeCafe();
    const add = (fromId: number, canPost: boolean) =>
      handleUpdate({
        update_id: 10,
        my_chat_member: {
          chat: { id: -100123, type: "channel", title: "Demo Café" },
          from: { id: fromId },
          date: 0,
          old_chat_member: { status: "left" },
          new_chat_member: { status: "administrator", can_post_messages: canPost },
        },
      });
    await add(5555, true); // not an owner
    expect((await db.business.findUniqueOrThrow({ where: { id: cafe.id } })).telegramChannelId).toBeNull();
    await add(1001, false); // owner, but can't post
    expect((await db.business.findUniqueOrThrow({ where: { id: cafe.id } })).telegramChannelId).toBeNull();
    await add(1001, true);
    expect((await db.business.findUniqueOrThrow({ where: { id: cafe.id } })).telegramChannelId).toBe("-100123");
  });

  it("routes staff messages to redemption and owner text to the job queue", async () => {
    await makeCafe();
    await handleUpdate(msg(2001, "ZZZ-99"));
    expect(tgRecorder().textsTo(2001)[0]).toContain("don't know the code");
    await handleUpdate(msg(1001, "We're out of avocado juice today", 3));
    expect(await db.job.count({ where: { type: "owner.message" } })).toBe(1);
  });
});
