import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { approvePosts } from "@/lib/content/review";
import { hasDb, makeCafe, resetDb } from "./helpers";

describe.skipIf(!hasDb)("Approving a post", () => {
  beforeEach(resetDb);

  it("sends a post that is already due out at the next tick, not after its back-off", async () => {
    const b = await makeCafe();
    const mk = (groupId: string) =>
      db.post.create({ data: { businessId: b.id, groupId, platform: "TELEGRAM", postType: "NEW_ITEM", timeSlot: "MORNING", caption: "Fresh macchiato this morning.", menuItemIds: [], scheduledAt: new Date(Date.now() - 60 * 60_000), status: "PENDING_APPROVAL" } });
    const post = await mk("g1");
    const other = await mk("g2");
    // The scheduler queued both when they fell due; each is backing off, waiting for the owner.
    const later = new Date(Date.now() + 10 * 60_000);
    for (const p of [post, other]) await db.job.create({ data: { type: "post.publish", payload: { postId: p.id }, idempotencyKey: `publish:${p.id}`, status: "PENDING", runAt: later } });

    expect(await approvePosts(b, "g1")).toBe(1);

    expect((await db.post.findUniqueOrThrow({ where: { id: post.id } })).status).toBe("APPROVED");
    expect((await db.job.findUniqueOrThrow({ where: { idempotencyKey: `publish:${post.id}` } })).runAt.getTime()).toBeLessThanOrEqual(Date.now());
    // The post nobody approved keeps waiting.
    expect((await db.job.findUniqueOrThrow({ where: { idempotencyKey: `publish:${other.id}` } })).runAt.getTime()).toBe(later.getTime());
  });
});
