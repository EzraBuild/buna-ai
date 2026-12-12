-- DropForeignKey
ALTER TABLE "rsvps" DROP CONSTRAINT "rsvps_customerId_fkey";

-- AlterTable
ALTER TABLE "rsvps" ALTER COLUMN "customerId" DROP NOT NULL;

-- AddForeignKey
ALTER TABLE "rsvps" ADD CONSTRAINT "rsvps_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
