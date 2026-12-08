-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "EmailStatus" ADD VALUE 'held';
ALTER TYPE "EmailStatus" ADD VALUE 'discarded';

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "reviewReminders" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "OutboundEmail" ADD COLUMN     "companyId" TEXT,
ADD COLUMN     "decidedById" TEXT,
ADD COLUMN     "heldHtml" TEXT,
ADD COLUMN     "heldText" TEXT;

-- CreateIndex
CREATE INDEX "OutboundEmail_companyId_status_idx" ON "OutboundEmail"("companyId", "status");

-- AddForeignKey
ALTER TABLE "OutboundEmail" ADD CONSTRAINT "OutboundEmail_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ── Guard (D-077) ──
-- Bodies carry links, so they are kept only while an email waits in the Outbox.
-- (Compared as text: a new enum value can't be used in the transaction that adds it.)
ALTER TABLE "OutboundEmail" ADD CONSTRAINT "outbound_email_body_only_while_held"
  CHECK ("status"::text = 'held' OR ("heldText" IS NULL AND "heldHtml" IS NULL));
