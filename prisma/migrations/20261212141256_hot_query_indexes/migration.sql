-- DropIndex
DROP INDEX "codes_businessId_status_idx";

-- DropIndex
DROP INDEX "jobs_finishedAt_idx";

-- CreateIndex
CREATE INDEX "bookings_customerId_idx" ON "bookings"("customerId");

-- CreateIndex
CREATE INDEX "codes_businessId_status_expiresAt_idx" ON "codes"("businessId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "codes_customerId_idx" ON "codes"("customerId");

-- CreateIndex
CREATE INDEX "conversations_customerId_idx" ON "conversations"("customerId");

-- CreateIndex
CREATE INDEX "feedback_customerId_idx" ON "feedback"("customerId");

-- CreateIndex
CREATE INDEX "jobs_type_finishedAt_idx" ON "jobs"("type", "finishedAt");

-- CreateIndex
CREATE INDEX "messages_businessId_role_createdAt_idx" ON "messages"("businessId", "role", "createdAt");

-- CreateIndex
CREATE INDEX "processed_updates_receivedAt_idx" ON "processed_updates"("receivedAt");

-- CreateIndex
CREATE INDEX "redemptions_campaignId_createdAt_idx" ON "redemptions"("campaignId", "createdAt");

-- CreateIndex
CREATE INDEX "redemptions_customerId_idx" ON "redemptions"("customerId");

-- CreateIndex
CREATE INDEX "rsvps_customerId_idx" ON "rsvps"("customerId");
