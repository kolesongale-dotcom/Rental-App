-- AlterEnum
ALTER TYPE "UnitKind" ADD VALUE 'both';

-- AlterEnum
ALTER TYPE "BlockReason" ADD VALUE 'lease';

-- AlterTable
ALTER TABLE "CalendarBlock" ADD COLUMN     "leaseId" TEXT;

-- CreateIndex
CREATE INDEX "CalendarBlock_leaseId_idx" ON "CalendarBlock"("leaseId");

-- AddForeignKey
ALTER TABLE "CalendarBlock" ADD CONSTRAINT "CalendarBlock_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Guard (D-081) ──
-- A lease block always names its lease, and only lease blocks do (like calendar_block_reservation).
-- Compared as text: the new enum value can't be used in the transaction that adds it.
ALTER TABLE "CalendarBlock" ADD CONSTRAINT "calendar_block_lease"
  CHECK (("reason"::text = 'lease') = ("leaseId" IS NOT NULL));
