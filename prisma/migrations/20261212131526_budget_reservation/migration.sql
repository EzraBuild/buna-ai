-- Reserved discount budget per goal, released per campaign once.
ALTER TABLE "campaigns" ADD COLUMN "releasedAt" TIMESTAMP(3);
ALTER TABLE "goals" ADD COLUMN "reservedCents" INTEGER NOT NULL DEFAULT 0;

-- Backfill: running offers hold their whole budget, ended ones what they spent (and count as released).
UPDATE "goals" g SET "reservedCents" = LEAST(COALESCE(g."budgetCents", 0), COALESCE((
  SELECT SUM(CASE WHEN c."status" = 'ENDED'
    THEN COALESCE((SELECT SUM(r."costCents") FROM "redemptions" r WHERE r."campaignId" = c."id"), 0)
    ELSE c."budgetCents" END)
  FROM "campaigns" c
  WHERE c."goalId" = g."id" AND c."status" IN ('ACTIVE', 'PAUSED', 'PENDING_APPROVAL', 'ENDED')), 0));
UPDATE "campaigns" SET "releasedAt" = CURRENT_TIMESTAMP WHERE "status" = 'ENDED';

-- The last line of defence for money: never negative, never over the budget, whatever the code does.
ALTER TABLE "goals" ADD CONSTRAINT "goals_budget_nonnegative" CHECK ("budgetCents" IS NULL OR "budgetCents" >= 0);
ALTER TABLE "goals" ADD CONSTRAINT "goals_reserved_within_budget" CHECK ("reservedCents" >= 0 AND ("budgetCents" IS NULL OR "reservedCents" <= "budgetCents"));
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_money_nonnegative" CHECK ("budgetCents" >= 0 AND "unitCostCents" >= 0);
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_money_nonnegative" CHECK ("priceCents" >= 0 AND "costFloorCents" >= 0);
ALTER TABLE "redemptions" ADD CONSTRAINT "redemptions_cost_nonnegative" CHECK ("costCents" >= 0);
