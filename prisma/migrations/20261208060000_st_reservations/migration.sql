
-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('active', 'consumed', 'expired', 'cancelled');

-- CreateEnum
CREATE TYPE "StaySource" AS ENUM ('direct', 'operator');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('pending', 'confirmed', 'in_stay', 'completed', 'cancelled', 'declined', 'no_show');

-- CreateEnum
CREATE TYPE "StayPaymentState" AS ENUM ('unpaid', 'partial', 'paid');

-- CreateEnum
CREATE TYPE "ReservationLineKind" AS ENUM ('night', 'discount', 'fee', 'tax');

-- CreateEnum
CREATE TYPE "StayPaymentStatus" AS ENUM ('received', 'void');

-- CreateEnum
CREATE TYPE "MessageDirection" AS ENUM ('from_guest', 'from_host');

-- CreateTable
CREATE TABLE "Guest" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Guest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Quote" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "ratePlanId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "status" "QuoteStatus" NOT NULL DEFAULT 'active',
    "source" "StaySource" NOT NULL DEFAULT 'direct',
    "checkIn" DATE NOT NULL,
    "checkOut" DATE NOT NULL,
    "adults" INTEGER NOT NULL,
    "children" INTEGER NOT NULL DEFAULT 0,
    "pets" INTEGER NOT NULL DEFAULT 0,
    "snapshot" JSONB NOT NULL,
    "lodgingCents" INTEGER NOT NULL,
    "discountCents" INTEGER NOT NULL DEFAULT 0,
    "feeCents" INTEGER NOT NULL,
    "taxCents" INTEGER NOT NULL,
    "depositCents" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Quote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reservation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "quoteId" TEXT,
    "confirmationCode" TEXT NOT NULL,
    "source" "StaySource" NOT NULL,
    "status" "ReservationStatus" NOT NULL,
    "checkIn" DATE NOT NULL,
    "checkOut" DATE NOT NULL,
    "nights" INTEGER NOT NULL,
    "adults" INTEGER NOT NULL,
    "children" INTEGER NOT NULL DEFAULT 0,
    "pets" INTEGER NOT NULL DEFAULT 0,
    "lodgingCents" INTEGER NOT NULL,
    "discountCents" INTEGER NOT NULL DEFAULT 0,
    "feeCents" INTEGER NOT NULL,
    "taxCents" INTEGER NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "depositCents" INTEGER NOT NULL DEFAULT 0,
    "paidCents" INTEGER NOT NULL DEFAULT 0,
    "paymentState" "StayPaymentState" NOT NULL DEFAULT 'unpaid',
    "paymentLinkUrl" TEXT,
    "paymentDueAt" TIMESTAMP(3),
    "cancellationPolicyId" TEXT,
    "bookingSnapshot" JSONB NOT NULL,
    "tripTokenHash" TEXT NOT NULL,
    "guestNotes" TEXT,
    "internalNotes" TEXT,
    "termsAcceptedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "decidedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "checkedInAt" TIMESTAMP(3),
    "checkedOutAt" TIMESTAMP(3),
    "reminderSentAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReservationLine" (
    "id" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "kind" "ReservationLineKind" NOT NULL,
    "date" DATE,
    "description" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReservationLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StayPayment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "receivedOn" DATE NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "reference" TEXT,
    "notes" TEXT,
    "status" "StayPaymentStatus" NOT NULL DEFAULT 'received',
    "recordedById" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StayPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conversation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "lastMessageAt" TIMESTAMP(3),
    "staffReadAt" TIMESTAMP(3),
    "guestReadAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "direction" "MessageDirection" NOT NULL,
    "senderUserId" TEXT,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Guest_companyId_email_key" ON "Guest"("companyId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "Quote_tokenHash_key" ON "Quote"("tokenHash");

-- CreateIndex
CREATE INDEX "Quote_companyId_status_expiresAt_idx" ON "Quote"("companyId", "status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_quoteId_key" ON "Reservation"("quoteId");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_confirmationCode_key" ON "Reservation"("confirmationCode");

-- CreateIndex
CREATE UNIQUE INDEX "Reservation_tripTokenHash_key" ON "Reservation"("tripTokenHash");

-- CreateIndex
CREATE INDEX "Reservation_companyId_propertyId_checkIn_idx" ON "Reservation"("companyId", "propertyId", "checkIn");

-- CreateIndex
CREATE INDEX "Reservation_guestId_idx" ON "Reservation"("guestId");

-- CreateIndex
CREATE INDEX "Reservation_unitId_checkIn_idx" ON "Reservation"("unitId", "checkIn");

-- CreateIndex
CREATE INDEX "ReservationLine_reservationId_idx" ON "ReservationLine"("reservationId");

-- CreateIndex
CREATE INDEX "StayPayment_reservationId_idx" ON "StayPayment"("reservationId");

-- CreateIndex
CREATE UNIQUE INDEX "StayPayment_companyId_number_key" ON "StayPayment"("companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_reservationId_key" ON "Conversation"("reservationId");

-- CreateIndex
CREATE INDEX "Conversation_companyId_lastMessageAt_idx" ON "Conversation"("companyId", "lastMessageAt");

-- CreateIndex
CREATE INDEX "Message_conversationId_createdAt_idx" ON "Message"("conversationId", "createdAt");

-- AddForeignKey
ALTER TABLE "CalendarBlock" ADD CONSTRAINT "CalendarBlock_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "Quote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReservationLine" ADD CONSTRAINT "ReservationLine_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayPayment" ADD CONSTRAINT "StayPayment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayPayment" ADD CONSTRAINT "StayPayment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayPayment" ADD CONSTRAINT "StayPayment_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ───────────── Short-term booking guards (brief §8.5, DECISIONS D-063) ─────────────

ALTER TABLE "Guest" ADD CONSTRAINT "guest_values" CHECK (
  "email" = lower("email") AND length("email") BETWEEN 3 AND 254 AND length("firstName") BETWEEN 1 AND 80 AND length("lastName") BETWEEN 1 AND 80);

ALTER TABLE "Quote" ADD CONSTRAINT "quote_values" CHECK (
  "checkOut" > "checkIn" AND "adults" >= 1 AND "children" >= 0 AND "pets" >= 0
  AND "lodgingCents" >= 0 AND "discountCents" >= 0 AND "feeCents" >= 0 AND "taxCents" >= 0 AND "depositCents" >= 0
  AND "totalCents" = "lodgingCents" + "feeCents" + "taxCents");

ALTER TABLE "Reservation" ADD CONSTRAINT "reservation_values" CHECK (
  "checkOut" > "checkIn" AND "nights" = ("checkOut" - "checkIn") AND "adults" >= 1 AND "children" >= 0 AND "pets" >= 0
  AND "lodgingCents" >= 0 AND "discountCents" >= 0 AND "feeCents" >= 0 AND "taxCents" >= 0 AND "depositCents" >= 0
  AND "totalCents" = "lodgingCents" + "feeCents" + "taxCents"
  AND "paidCents" BETWEEN 0 AND "totalCents"
  AND "paymentState" = (CASE WHEN "paidCents" = 0 THEN 'unpaid' WHEN "paidCents" >= "totalCents" THEN 'paid' ELSE 'partial' END)::"StayPaymentState");

-- A booking's identity, stay and money never change (changes will be amendments, a later slice).
CREATE OR REPLACE FUNCTION rentals_reservation_guard() RETURNS trigger AS $$
BEGIN
  IF NEW."companyId" IS DISTINCT FROM OLD."companyId" OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
     OR NEW."unitId" IS DISTINCT FROM OLD."unitId" OR NEW."listingId" IS DISTINCT FROM OLD."listingId"
     OR NEW."guestId" IS DISTINCT FROM OLD."guestId" OR NEW."quoteId" IS DISTINCT FROM OLD."quoteId"
     OR NEW."confirmationCode" IS DISTINCT FROM OLD."confirmationCode" OR NEW."source" IS DISTINCT FROM OLD."source"
     OR NEW."checkIn" IS DISTINCT FROM OLD."checkIn" OR NEW."checkOut" IS DISTINCT FROM OLD."checkOut"
     OR NEW."lodgingCents" IS DISTINCT FROM OLD."lodgingCents" OR NEW."discountCents" IS DISTINCT FROM OLD."discountCents"
     OR NEW."feeCents" IS DISTINCT FROM OLD."feeCents" OR NEW."taxCents" IS DISTINCT FROM OLD."taxCents"
     OR NEW."totalCents" IS DISTINCT FROM OLD."totalCents" OR NEW."depositCents" IS DISTINCT FROM OLD."depositCents"
     OR NEW."bookingSnapshot"::text IS DISTINCT FROM OLD."bookingSnapshot"::text THEN
    RAISE EXCEPTION 'Reservation % stay and amounts cannot change', OLD."confirmationCode" USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" IN ('cancelled', 'declined', 'no_show', 'completed') AND NEW."status" IS DISTINCT FROM OLD."status" THEN
    RAISE EXCEPTION 'Reservation % is closed (%)', OLD."confirmationCode", OLD."status" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Reservation_guard" BEFORE UPDATE ON "Reservation" FOR EACH ROW EXECUTE FUNCTION rentals_reservation_guard();
CREATE TRIGGER "Reservation_no_delete" BEFORE DELETE ON "Reservation" FOR EACH ROW EXECUTE FUNCTION rentals_reject_change();

-- Lines are append-only and must add up to the reservation total when the transaction commits.
CREATE TRIGGER "ReservationLine_append_only" BEFORE UPDATE OR DELETE ON "ReservationLine" FOR EACH ROW EXECUTE FUNCTION rentals_reject_change();
CREATE OR REPLACE FUNCTION rentals_reservation_lines_match(rid text) RETURNS void AS $$
DECLARE total int; lines int;
BEGIN
  SELECT "totalCents" INTO total FROM "Reservation" WHERE "id" = rid;
  SELECT COALESCE(SUM("amountCents"), 0) INTO lines FROM "ReservationLine" WHERE "reservationId" = rid;
  IF total IS DISTINCT FROM lines THEN
    RAISE EXCEPTION 'Reservation lines (%) do not add up to the total (%)', lines, total USING ERRCODE = 'P0001';
  END IF;
END
$$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION rentals_reservation_total_check() RETURNS trigger AS $$
BEGIN PERFORM rentals_reservation_lines_match(NEW."id"); RETURN NULL; END
$$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION rentals_reservation_line_total_check() RETURNS trigger AS $$
BEGIN PERFORM rentals_reservation_lines_match(NEW."reservationId"); RETURN NULL; END
$$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER "Reservation_total_check" AFTER INSERT ON "Reservation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rentals_reservation_total_check();
CREATE CONSTRAINT TRIGGER "ReservationLine_total_check" AFTER INSERT ON "ReservationLine"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rentals_reservation_line_total_check();

-- Stay payments: positive, never deleted, facts fixed, received → void only.
ALTER TABLE "StayPayment" ADD CONSTRAINT "stay_payment_values" CHECK ("amountCents" > 0 AND ("status" <> 'void' OR "voidedAt" IS NOT NULL));
CREATE TRIGGER "StayPayment_no_delete" BEFORE DELETE ON "StayPayment" FOR EACH ROW EXECUTE FUNCTION rentals_reject_change();
CREATE OR REPLACE FUNCTION rentals_stay_payment_guard() RETURNS trigger AS $$
BEGIN
  IF NEW."companyId" IS DISTINCT FROM OLD."companyId" OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
     OR NEW."reservationId" IS DISTINCT FROM OLD."reservationId" OR NEW."number" IS DISTINCT FROM OLD."number"
     OR NEW."receivedOn" IS DISTINCT FROM OLD."receivedOn" OR NEW."amountCents" IS DISTINCT FROM OLD."amountCents"
     OR NEW."method" IS DISTINCT FROM OLD."method" THEN
    RAISE EXCEPTION 'Payment % details cannot change; void it and record a new one', OLD."number" USING ERRCODE = 'P0001';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (OLD."status" = 'received' AND NEW."status" = 'void') THEN
    RAISE EXCEPTION 'Payment % cannot go from % to %', OLD."number", OLD."status", NEW."status" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER "StayPayment_guard" BEFORE UPDATE ON "StayPayment" FOR EACH ROW EXECUTE FUNCTION rentals_stay_payment_guard();

-- Messages are a record of what was said: no edits, no deletes.
ALTER TABLE "Message" ADD CONSTRAINT "message_values" CHECK (length("body") BETWEEN 1 AND 4000);
CREATE TRIGGER "Message_append_only" BEFORE UPDATE OR DELETE ON "Message" FOR EACH ROW EXECUTE FUNCTION rentals_reject_change();

-- Only reservations hold nights with a reservation link, and every such block names its reservation.
ALTER TABLE "CalendarBlock" ADD CONSTRAINT "calendar_block_reservation" CHECK (("reason" = 'reservation') = ("reservationId" IS NOT NULL));
