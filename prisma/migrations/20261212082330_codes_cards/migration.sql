-- AlterTable
ALTER TABLE "codes" ADD COLUMN     "validFrom" TIMESTAMP(3) NOT NULL;

-- AlterTable
ALTER TABLE "loyalty_cards" ADD COLUMN     "number" TEXT NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "loyalty_cards_businessId_number_key" ON "loyalty_cards"("businessId", "number");
