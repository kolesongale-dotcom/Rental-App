-- AlterEnum
ALTER TYPE "StaffNotice" ADD VALUE 'request_waiting';

-- AlterEnum
ALTER TYPE "ReservationLineKind" ADD VALUE 'adjustment';

-- AlterTable
ALTER TABLE "Reservation" ADD COLUMN     "adjustmentCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "guestAccountId" TEXT,
ADD COLUMN     "requestRemindedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "GuestAccount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GuestAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GuestSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GuestSession_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GuestAccount_companyId_email_key" ON "GuestAccount"("companyId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "GuestSession_tokenHash_key" ON "GuestSession"("tokenHash");

-- CreateIndex
CREATE INDEX "GuestSession_accountId_idx" ON "GuestSession"("accountId");

-- CreateIndex
CREATE INDEX "GuestSession_expiresAt_idx" ON "GuestSession"("expiresAt");

-- AddForeignKey
ALTER TABLE "GuestAccount" ADD CONSTRAINT "GuestAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GuestSession" ADD CONSTRAINT "GuestSession_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "GuestAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_guestAccountId_fkey" FOREIGN KEY ("guestAccountId") REFERENCES "GuestAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;


CREATE INDEX "Reservation_guestAccountId_idx" ON "Reservation"("guestAccountId");

ALTER TABLE "GuestAccount" ADD CONSTRAINT "guest_account_values" CHECK ("email" = lower("email") AND length("email") BETWEEN 3 AND 254);

-- D-085: staff may set the price when accepting a request. The total now includes the adjustment.
ALTER TABLE "Reservation" DROP CONSTRAINT "reservation_values";
ALTER TABLE "Reservation" ADD CONSTRAINT "reservation_values" CHECK (
  "checkOut" > "checkIn" AND "nights" = ("checkOut" - "checkIn") AND "adults" >= 1 AND "children" >= 0 AND "pets" >= 0
  AND "lodgingCents" >= 0 AND "discountCents" >= 0 AND "feeCents" >= 0 AND "taxCents" >= 0 AND "depositCents" >= 0
  AND "totalCents" >= 0
  AND "totalCents" = "lodgingCents" + "feeCents" + "taxCents" + "adjustmentCents"
  AND "paidCents" BETWEEN 0 AND "totalCents"
  AND "paymentState" = (CASE WHEN "paidCents" = 0 THEN 'unpaid' WHEN "paidCents" >= "totalCents" THEN 'paid' ELSE 'partial' END)::"StayPaymentState");

-- A booking's stay and money still never change, except that the adjustment (and so the total)
-- may be set while the request is still pending, i.e. in the same update that accepts it.
CREATE OR REPLACE FUNCTION rentals_reservation_guard() RETURNS trigger AS $$
BEGIN
  IF NEW."companyId" IS DISTINCT FROM OLD."companyId" OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
     OR NEW."unitId" IS DISTINCT FROM OLD."unitId" OR NEW."listingId" IS DISTINCT FROM OLD."listingId"
     OR NEW."guestId" IS DISTINCT FROM OLD."guestId" OR NEW."quoteId" IS DISTINCT FROM OLD."quoteId"
     OR NEW."confirmationCode" IS DISTINCT FROM OLD."confirmationCode" OR NEW."source" IS DISTINCT FROM OLD."source"
     OR NEW."checkIn" IS DISTINCT FROM OLD."checkIn" OR NEW."checkOut" IS DISTINCT FROM OLD."checkOut"
     OR NEW."lodgingCents" IS DISTINCT FROM OLD."lodgingCents" OR NEW."discountCents" IS DISTINCT FROM OLD."discountCents"
     OR NEW."feeCents" IS DISTINCT FROM OLD."feeCents" OR NEW."taxCents" IS DISTINCT FROM OLD."taxCents"
     OR NEW."depositCents" IS DISTINCT FROM OLD."depositCents"
     OR NEW."bookingSnapshot"::text IS DISTINCT FROM OLD."bookingSnapshot"::text THEN
    RAISE EXCEPTION 'Reservation % stay and amounts cannot change', OLD."confirmationCode" USING ERRCODE = 'P0001';
  END IF;
  IF (NEW."totalCents" IS DISTINCT FROM OLD."totalCents" OR NEW."adjustmentCents" IS DISTINCT FROM OLD."adjustmentCents") AND OLD."status" <> 'pending' THEN
    RAISE EXCEPTION 'Reservation % price can only be set while it is a request', OLD."confirmationCode" USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" IN ('cancelled', 'declined', 'no_show', 'completed') AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    RAISE EXCEPTION 'Reservation % is closed (%)', OLD."confirmationCode", OLD."status" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

-- The lines must still add up when a total changes.
CREATE CONSTRAINT TRIGGER "Reservation_total_recheck" AFTER UPDATE OF "totalCents" ON "Reservation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rentals_reservation_total_check();
