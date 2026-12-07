-- CreateEnum
CREATE TYPE "StayAgreementStatus" AS ENUM ('pending', 'signed', 'void');

-- CreateEnum
CREATE TYPE "SecurityDepositStatus" AS ENUM ('expected', 'received', 'released', 'partially_kept', 'kept', 'cancelled');

-- CreateEnum
CREATE TYPE "PropertyTaskType" AS ENUM ('turnover_clean', 'inspection', 'maintenance', 'other');

-- CreateEnum
CREATE TYPE "PropertyTaskStatus" AS ENUM ('open', 'in_progress', 'done', 'cancelled');

-- CreateEnum
CREATE TYPE "PropertyTaskPriority" AS ENUM ('low', 'normal', 'high');

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "stayAgreementTerms" TEXT;

-- CreateTable
CREATE TABLE "StayAgreement" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "StayAgreementStatus" NOT NULL DEFAULT 'pending',
    "terms" TEXT NOT NULL,
    "termsHash" TEXT NOT NULL,
    "signerName" TEXT,
    "signedAt" TIMESTAMP(3),
    "signerIp" TEXT,
    "signerUserAgent" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StayAgreement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityDeposit" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "reservationId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" "SecurityDepositStatus" NOT NULL DEFAULT 'expected',
    "receivedOn" DATE,
    "method" "PaymentMethod",
    "reference" TEXT,
    "settledOn" DATE,
    "keptCents" INTEGER NOT NULL DEFAULT 0,
    "keptReason" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SecurityDeposit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PropertyTask" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "reservationId" TEXT,
    "type" "PropertyTaskType" NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT,
    "status" "PropertyTaskStatus" NOT NULL DEFAULT 'open',
    "priority" "PropertyTaskPriority" NOT NULL DEFAULT 'normal',
    "dueOn" DATE NOT NULL,
    "dueTime" TEXT,
    "assigneeId" TEXT,
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "completionNotes" TEXT,
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "idempotencyKey" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PropertyTask_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StayAgreement_companyId_propertyId_status_idx" ON "StayAgreement"("companyId", "propertyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "StayAgreement_reservationId_version_key" ON "StayAgreement"("reservationId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "SecurityDeposit_reservationId_key" ON "SecurityDeposit"("reservationId");

-- CreateIndex
CREATE INDEX "SecurityDeposit_companyId_propertyId_status_idx" ON "SecurityDeposit"("companyId", "propertyId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PropertyTask_idempotencyKey_key" ON "PropertyTask"("idempotencyKey");

-- CreateIndex
CREATE INDEX "PropertyTask_companyId_propertyId_status_dueOn_idx" ON "PropertyTask"("companyId", "propertyId", "status", "dueOn");

-- CreateIndex
CREATE INDEX "PropertyTask_assigneeId_status_idx" ON "PropertyTask"("assigneeId", "status");

-- AddForeignKey
ALTER TABLE "StayAgreement" ADD CONSTRAINT "StayAgreement_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayAgreement" ADD CONSTRAINT "StayAgreement_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayAgreement" ADD CONSTRAINT "StayAgreement_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityDeposit" ADD CONSTRAINT "SecurityDeposit_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityDeposit" ADD CONSTRAINT "SecurityDeposit_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityDeposit" ADD CONSTRAINT "SecurityDeposit_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyTask" ADD CONSTRAINT "PropertyTask_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyTask" ADD CONSTRAINT "PropertyTask_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyTask" ADD CONSTRAINT "PropertyTask_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyTask" ADD CONSTRAINT "PropertyTask_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PropertyTask" ADD CONSTRAINT "PropertyTask_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ───────────── Guards (D-065, D-066, D-067) ─────────────

-- Agreements: the text is frozen; pending -> signed (with signer and time) or void; signed is final. Never deleted.
ALTER TABLE "StayAgreement" ADD CONSTRAINT "stay_agreement_values" CHECK (
  "version" >= 1 AND length("terms") BETWEEN 1 AND 50000 AND length("termsHash") = 64
  AND (("status" = 'signed') = ("signedAt" IS NOT NULL AND "signerName" IS NOT NULL AND length(trim("signerName")) BETWEEN 2 AND 120))
  AND (("status" = 'void') = ("voidedAt" IS NOT NULL))
);
CREATE UNIQUE INDEX "stay_agreement_one_current" ON "StayAgreement" ("reservationId") WHERE "status" <> 'void';

CREATE OR REPLACE FUNCTION rentals_stay_agreement_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Agreements are kept as a record' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."companyId" IS DISTINCT FROM OLD."companyId" OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
     OR NEW."reservationId" IS DISTINCT FROM OLD."reservationId" OR NEW."version" IS DISTINCT FROM OLD."version"
     OR NEW."terms" IS DISTINCT FROM OLD."terms" OR NEW."termsHash" IS DISTINCT FROM OLD."termsHash"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'An agreement''s text cannot change; issue a new version' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" <> 'pending' AND (NEW IS DISTINCT FROM OLD) THEN
    RAISE EXCEPTION 'A % agreement cannot change', OLD."status" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER "StayAgreement_guard" BEFORE UPDATE OR DELETE ON "StayAgreement" FOR EACH ROW EXECUTE FUNCTION rentals_stay_agreement_guard();

-- Deposits: amount fixed; kept amount matches the status; forward-only states. Never deleted.
ALTER TABLE "SecurityDeposit" ADD CONSTRAINT "security_deposit_values" CHECK (
  "amountCents" > 0 AND "keptCents" BETWEEN 0 AND "amountCents"
  AND ("status" <> 'released' OR "keptCents" = 0)
  AND ("status" <> 'partially_kept' OR ("keptCents" > 0 AND "keptCents" < "amountCents" AND "keptReason" IS NOT NULL))
  AND ("status" <> 'kept' OR ("keptCents" = "amountCents" AND "keptReason" IS NOT NULL))
  AND ("status" NOT IN ('expected', 'cancelled') OR "keptCents" = 0)
  AND (("status" IN ('received', 'released', 'partially_kept', 'kept')) = ("receivedOn" IS NOT NULL))
  AND (("status" IN ('released', 'partially_kept', 'kept')) = ("settledOn" IS NOT NULL))
);

CREATE OR REPLACE FUNCTION rentals_security_deposit_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Deposits are kept as a record' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."companyId" IS DISTINCT FROM OLD."companyId" OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
     OR NEW."reservationId" IS DISTINCT FROM OLD."reservationId" OR NEW."amountCents" IS DISTINCT FROM OLD."amountCents" THEN
    RAISE EXCEPTION 'A deposit''s amount and stay cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" IN ('released', 'partially_kept', 'kept', 'cancelled') AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'A settled deposit cannot change' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
       (OLD."status" = 'expected' AND NEW."status" IN ('received', 'cancelled'))
    OR (OLD."status" = 'received' AND NEW."status" IN ('released', 'partially_kept', 'kept'))) THEN
    RAISE EXCEPTION 'A deposit cannot go from % to %', OLD."status", NEW."status" USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" = 'received' AND NEW."status" = 'received' AND (NEW."receivedOn" IS DISTINCT FROM OLD."receivedOn" OR NEW."method" IS DISTINCT FROM OLD."method") THEN
    RAISE EXCEPTION 'Received deposit details cannot change' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER "SecurityDeposit_guard" BEFORE UPDATE OR DELETE ON "SecurityDeposit" FOR EACH ROW EXECUTE FUNCTION rentals_security_deposit_guard();

-- Tasks: sane values; done tasks record when; the checklist is a list.
ALTER TABLE "PropertyTask" ADD CONSTRAINT "property_task_values" CHECK (
  length(trim("title")) BETWEEN 1 AND 200
  AND ("dueTime" IS NULL OR "dueTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
  AND jsonb_typeof("checklist") = 'array' AND jsonb_array_length("checklist") <= 50
  AND (("status" = 'done') = ("completedAt" IS NOT NULL))
  AND (("status" = 'cancelled') = ("cancelledAt" IS NOT NULL))
  AND ("type" <> 'turnover_clean' OR "reservationId" IS NOT NULL OR "idempotencyKey" IS NULL)
);

-- Existing stays: an expected deposit where one is due (agreements and turnover tasks are filled by the stays job).
INSERT INTO "SecurityDeposit" ("id", "companyId", "propertyId", "reservationId", "amountCents", "status", "createdAt", "updatedAt")
SELECT 'dep_' || r."id", r."companyId", r."propertyId", r."id", r."depositCents",
       CASE WHEN r."status" IN ('cancelled', 'declined', 'no_show') THEN 'cancelled'::"SecurityDepositStatus" ELSE 'expected'::"SecurityDepositStatus" END,
       now(), now()
FROM "Reservation" r WHERE r."depositCents" > 0;
