import { db } from "@/lib/db";

/**
 * Tenant isolation, enforced in one place (docs/ENGINEERING.md "Security").
 *
 * tenantDb(businessId) is the Prisma client every dashboard page and server action uses. For every
 * model that belongs to a café it adds `businessId` to the filter of every read, update and delete,
 * sets it on every create, and refuses a write that names another café. A request can therefore
 * only see and change its own café's rows, whatever the query forgets.
 *
 * Shared reference data (the national calendar) and operational tables keyed by business but read
 * across cafés by the runtime (jobs, agent runs, alerts, the outbox) are not scoped here; the
 * runtime reads them by explicit business id from the job it is running.
 */

export const TENANT_MODELS = new Set([
  "Member", "PlatformAccount", "MenuItem", "VoiceExample", "Note", "Goal", "Plan", "PlanTask", "Checkpoint", "Approval",
  "BoardItem", "Learning", "Campaign", "Post", "PostKit", "OfferLink", "Code", "Redemption", "Customer", "ChatContext",
  "Conversation", "Message", "Booking", "Event", "Rsvp", "LoyaltyCard", "Stamp", "Feedback", "Arm", "Competitor",
  "CompetitorNote", "DailyStat", "ActionLog", "MenuImport",
  "LlmUsage",
]);

/** Models with a nullable businessId that are shared or operational (see above). */
export const UNSCOPED_MODELS = new Set(["CalendarDay", "Job", "AgentRun", "Alert", "SimRun", "OutboxMessage"]);

export class TenantViolationError extends Error {
  constructor(model: string, operation: string) {
    super(`Refused: ${model}.${operation} named another café.`);
    this.name = "TenantViolationError";
  }
}

const READ_OR_FILTERED = new Set(["findUnique", "findUniqueOrThrow", "findFirst", "findFirstOrThrow", "findMany", "count", "aggregate", "groupBy", "update", "updateMany", "delete", "deleteMany", "updateManyAndReturn"]);

type Args = Record<string, unknown> & { where?: Record<string, unknown>; data?: unknown; create?: Record<string, unknown> };

function scopeWhere(model: string, operation: string, where: Record<string, unknown> | undefined, businessId: string) {
  const w = where ?? {};
  if (w.businessId !== undefined && w.businessId !== businessId) throw new TenantViolationError(model, operation);
  return { ...w, businessId };
}

function scopeData(model: string, operation: string, data: unknown, businessId: string): unknown {
  if (Array.isArray(data)) return data.map((d) => scopeData(model, operation, d, businessId));
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.businessId !== undefined && d.businessId !== businessId) throw new TenantViolationError(model, operation);
  const connect = (d.business as { connect?: { id?: string } } | undefined)?.connect;
  if (connect && connect.id !== businessId) throw new TenantViolationError(model, operation);
  return connect ? d : { ...d, businessId };
}

export function tenantDb(businessId: string) {
  if (!businessId) throw new Error("tenantDb needs a business id");
  return db.$extends({
    name: "tenant",
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const a = (args ?? {}) as Args;
          if (model === "Business") {
            if (READ_OR_FILTERED.has(operation)) {
              const w = a.where ?? {};
              if (w.id !== undefined && w.id !== businessId) throw new TenantViolationError(model, operation);
              a.where = { ...w, id: businessId };
            } else if (operation !== "create" && operation !== "createMany") throw new TenantViolationError(model, operation);
            return query(a);
          }
          if (!TENANT_MODELS.has(model)) return query(a);
          if (READ_OR_FILTERED.has(operation)) a.where = scopeWhere(model, operation, a.where, businessId);
          else if (operation === "create" || operation === "createMany" || operation === "createManyAndReturn") a.data = scopeData(model, operation, a.data, businessId);
          else if (operation === "upsert") {
            a.where = scopeWhere(model, operation, a.where, businessId);
            a.create = scopeData(model, operation, a.create, businessId) as Record<string, unknown>;
            if (a.update && typeof a.update === "object" && "businessId" in (a.update as object) && (a.update as Record<string, unknown>).businessId !== businessId) throw new TenantViolationError(model, operation);
          }
          return query(a);
        },
      },
    },
  });
}

export type TenantDb = ReturnType<typeof tenantDb>;
