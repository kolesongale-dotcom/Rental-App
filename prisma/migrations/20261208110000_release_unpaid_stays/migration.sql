-- AlterTable
ALTER TABLE "Listing" ADD COLUMN     "releaseUnpaidDays" INTEGER DEFAULT 2;

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "releaseUnpaidAt" TIMESTAMP(3);


-- ── Guards (D-074) ──
ALTER TABLE "Listing" ADD CONSTRAINT "listing_release_unpaid_days" CHECK ("releaseUnpaidDays" IS NULL OR "releaseUnpaidDays" BETWEEN 1 AND 30);
ALTER TABLE "Reservation" ADD CONSTRAINT "reservation_release_after_due" CHECK ("releaseUnpaidAt" IS NULL OR ("paymentDueAt" IS NOT NULL AND "releaseUnpaidAt" > "paymentDueAt"));
