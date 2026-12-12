import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { hasDb } from "./helpers";

/** The hot queries and the index each one uses (docs/ENGINEERING.md "Data and privacy"). */
const HOT = [
  { query: "claim due jobs", table: "jobs", columns: ["status", "runAt"] },
  { query: "recover stuck jobs", table: "jobs", columns: ["status", "lockedUntil"] },
  { query: "job metrics and SLOs", table: "jobs", columns: ["type", "finishedAt"] },
  { query: "redeem a code", table: "codes", columns: ["businessId", "code"] },
  { query: "one code per customer per offer (claims)", table: "codes", columns: ["campaignId", "customerId"] },
  { query: "expire codes", table: "codes", columns: ["businessId", "status", "expiresAt"] },
  { query: "a customer's codes", table: "codes", columns: ["customerId"] },
  { query: "a redemption per code", table: "redemptions", columns: ["codeId"] },
  { query: "redemption idempotency", table: "redemptions", columns: ["idempotencyKey"] },
  { query: "results by day", table: "redemptions", columns: ["businessId", "createdAt"] },
  { query: "results and budget per offer", table: "redemptions", columns: ["campaignId", "createdAt"] },
  { query: "open a claim link", table: "offer_links", columns: ["startParam"] },
  { query: "posts due", table: "posts", columns: ["businessId", "status", "scheduledAt"] },
  { query: "webhook dedupe", table: "processed_updates", columns: ["updateId"] },
  { query: "webhook SLO", table: "processed_updates", columns: ["receivedAt"] },
  { query: "outbox keys", table: "outbox", columns: ["key"] },
  { query: "a conversation's messages", table: "messages", columns: ["conversationId", "createdAt"] },
  { query: "traces per café", table: "agent_runs", columns: ["businessId", "createdAt"] },
];

describe.skipIf(!hasDb)("Indexes for the hot queries", () => {
  it("every hot query has an index that starts with its columns", async () => {
    const rows = await db.$queryRaw<{ tablename: string; indexdef: string }[]>`SELECT tablename, indexdef FROM pg_indexes WHERE schemaname = 'public'`;
    const missing = HOT.filter((h) => {
      // Postgres quotes only the names that need it ("runAt", not status): compare without quotes.
      const prefix = `(${h.columns.join(", ")}`;
      return !rows.some((r) => r.tablename === h.table && r.indexdef.replace(/"/g, "").includes(prefix));
    });
    expect(missing.map((m) => `${m.query}: ${m.table}(${m.columns.join(", ")})`)).toEqual([]);
  });
});
