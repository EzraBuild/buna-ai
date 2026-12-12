-- AlterTable
ALTER TABLE "approvals" ADD COLUMN     "actionKey" TEXT,
ADD COLUMN     "planTaskId" TEXT;

-- AlterTable
ALTER TABLE "campaigns" ADD COLUMN     "planKey" TEXT;
