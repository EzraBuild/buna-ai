-- AlterTable
ALTER TABLE "agent_runs" ADD COLUMN     "jobId" TEXT,
ADD COLUMN     "requestId" TEXT;

-- AlterTable
ALTER TABLE "jobs" ADD COLUMN     "durationMs" INTEGER,
ADD COLUMN     "queueDelayMs" INTEGER;

-- AlterTable
ALTER TABLE "processed_updates" ADD COLUMN     "durationMs" INTEGER,
ADD COLUMN     "ok" BOOLEAN;

-- CreateTable
CREATE TABLE "heartbeats" (
    "name" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "data" JSONB,

    CONSTRAINT "heartbeats_pkey" PRIMARY KEY ("name")
);

-- CreateIndex
CREATE INDEX "jobs_finishedAt_idx" ON "jobs"("finishedAt");
