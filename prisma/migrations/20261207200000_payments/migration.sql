-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('cash', 'check', 'ach', 'zelle', 'venmo', 'money_order', 'card', 'other');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('pending', 'confirmed', 'rejected', 'void');

-- CreateEnum
CREATE TYPE "PaymentSource" AS ENUM ('staff', 'tenant', 'gateway');

-- CreateEnum
CREATE TYPE "ReminderType" AS ENUM ('upcoming', 'due_today', 'overdue', 'manual');

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "receiptPrefix" TEXT NOT NULL DEFAULT 'RCT',
ADD COLUMN     "reminderDaysBefore" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "reminderOverdueDays" INTEGER[] DEFAULT ARRAY[1, 3, 7]::INTEGER[],
ADD COLUMN     "remindersEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "tenantId" TEXT,
    "number" TEXT NOT NULL,
    "receivedOn" DATE NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "checkNumber" TEXT,
    "reference" TEXT,
    "notes" TEXT,
    "source" "PaymentSource" NOT NULL DEFAULT 'staff',
    "status" "PaymentStatus" NOT NULL DEFAULT 'confirmed',
    "recordedById" TEXT,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "rejectReason" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAllocation" (
    "id" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReminderLog" (
    "id" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "type" "ReminderType" NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "toEmail" TEXT NOT NULL,
    "delivered" BOOLEAN NOT NULL DEFAULT false,
    "sentById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReminderLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Payment_companyId_status_receivedOn_idx" ON "Payment"("companyId", "status", "receivedOn");

-- CreateIndex
CREATE INDEX "Payment_leaseId_idx" ON "Payment"("leaseId");

-- CreateIndex
CREATE INDEX "Payment_propertyId_idx" ON "Payment"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_companyId_number_key" ON "Payment"("companyId", "number");

-- CreateIndex
CREATE INDEX "PaymentAllocation_invoiceId_idx" ON "PaymentAllocation"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAllocation_paymentId_invoiceId_key" ON "PaymentAllocation"("paymentId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "ReminderLog_dedupeKey_key" ON "ReminderLog"("dedupeKey");

-- CreateIndex
CREATE INDEX "ReminderLog_invoiceId_idx" ON "ReminderLog"("invoiceId");

-- CreateIndex
CREATE INDEX "ReminderLog_leaseId_idx" ON "ReminderLog"("leaseId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderLog" ADD CONSTRAINT "ReminderLog_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderLog" ADD CONSTRAINT "ReminderLog_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ───────────── Payment guards (brief §8.5, DECISIONS D-042) ─────────────

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_amount_positive" CHECK ("amountCents" > 0);
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_amount_positive" CHECK ("amountCents" > 0);
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_void_unpaid" CHECK ("status" <> 'void' OR "paidCents" = 0);
ALTER TABLE "Company" ADD CONSTRAINT "Company_reminder_days" CHECK ("reminderDaysBefore" BETWEEN 0 AND 30);

-- Allocations are append-only; payments are never deleted.
CREATE TRIGGER "PaymentAllocation_append_only" BEFORE UPDATE OR DELETE ON "PaymentAllocation"
  FOR EACH ROW EXECUTE FUNCTION rentals_reject_change();
CREATE TRIGGER "Payment_no_delete" BEFORE DELETE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION rentals_reject_change();

-- A payment's facts never change; status only moves pending→confirmed|rejected or confirmed→void.
CREATE OR REPLACE FUNCTION rentals_payment_guard() RETURNS trigger AS $$
BEGIN
  IF NEW."companyId" IS DISTINCT FROM OLD."companyId"
     OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
     OR NEW."leaseId" IS DISTINCT FROM OLD."leaseId"
     OR NEW."tenantId" IS DISTINCT FROM OLD."tenantId"
     OR NEW."number" IS DISTINCT FROM OLD."number"
     OR NEW."receivedOn" IS DISTINCT FROM OLD."receivedOn"
     OR NEW."amountCents" IS DISTINCT FROM OLD."amountCents"
     OR NEW."method" IS DISTINCT FROM OLD."method"
     OR NEW."source" IS DISTINCT FROM OLD."source" THEN
    RAISE EXCEPTION 'Payment % details cannot change; void it and record a new one', OLD."number" USING ERRCODE = 'P0001';
  END IF;
  IF NEW."status" IS DISTINCT FROM OLD."status" AND NOT (
       (OLD."status" = 'pending' AND NEW."status" IN ('confirmed', 'rejected'))
    OR (OLD."status" = 'confirmed' AND NEW."status" = 'void')) THEN
    RAISE EXCEPTION 'Payment % cannot go from % to %', OLD."number", OLD."status", NEW."status" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Payment_guard" BEFORE UPDATE ON "Payment" FOR EACH ROW EXECUTE FUNCTION rentals_payment_guard();

-- An allocation must point at an invoice of the payment's own lease.
CREATE OR REPLACE FUNCTION rentals_allocation_same_lease() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Payment" p JOIN "Invoice" i ON i."leaseId" = p."leaseId"
    WHERE p."id" = NEW."paymentId" AND i."id" = NEW."invoiceId") THEN
    RAISE EXCEPTION 'A payment can only pay invoices of its own lease' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER "PaymentAllocation_same_lease" BEFORE INSERT ON "PaymentAllocation"
  FOR EACH ROW EXECUTE FUNCTION rentals_allocation_same_lease();

-- At commit: a payment is fully allocated, and each invoice's paidCents equals
-- its confirmed allocations and never exceeds its total.
CREATE OR REPLACE FUNCTION rentals_check_invoice_paid(inv_id text) RETURNS void AS $$
DECLARE
  cached int;
  total int;
  confirmed bigint;
BEGIN
  SELECT "paidCents", "totalCents" INTO cached, total FROM "Invoice" WHERE "id" = inv_id;
  SELECT COALESCE(SUM(a."amountCents"), 0) INTO confirmed
    FROM "PaymentAllocation" a JOIN "Payment" p ON p."id" = a."paymentId"
    WHERE a."invoiceId" = inv_id AND p."status" = 'confirmed';
  IF cached IS DISTINCT FROM confirmed THEN
    RAISE EXCEPTION 'Invoice paid amount % does not equal confirmed payments %', cached, confirmed USING ERRCODE = 'P0001';
  END IF;
  IF confirmed > total THEN
    RAISE EXCEPTION 'Invoice would be overpaid (% paid of %)', confirmed, total USING ERRCODE = 'P0001';
  END IF;
END
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION rentals_payment_check() RETURNS trigger AS $$
DECLARE
  pay_id text;
  amount int;
  allocated bigint;
  inv record;
BEGIN
  IF TG_TABLE_NAME = 'Invoice' THEN
    PERFORM rentals_check_invoice_paid(NEW."id");
    RETURN NULL;
  END IF;
  IF TG_TABLE_NAME = 'Payment' THEN
    pay_id := NEW."id";
  ELSE
    pay_id := NEW."paymentId";
  END IF;
  SELECT "amountCents" INTO amount FROM "Payment" WHERE "id" = pay_id;
  SELECT COALESCE(SUM("amountCents"), 0) INTO allocated FROM "PaymentAllocation" WHERE "paymentId" = pay_id;
  IF allocated IS DISTINCT FROM amount THEN
    RAISE EXCEPTION 'Payment amount % does not equal its allocations %', amount, allocated USING ERRCODE = 'P0001';
  END IF;
  FOR inv IN SELECT DISTINCT "invoiceId" FROM "PaymentAllocation" WHERE "paymentId" = pay_id LOOP
    PERFORM rentals_check_invoice_paid(inv."invoiceId");
  END LOOP;
  RETURN NULL;
END
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "Payment_check" AFTER INSERT OR UPDATE ON "Payment"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rentals_payment_check();
CREATE CONSTRAINT TRIGGER "PaymentAllocation_check" AFTER INSERT ON "PaymentAllocation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rentals_payment_check();
CREATE CONSTRAINT TRIGGER "Invoice_paid_check" AFTER INSERT OR UPDATE ON "Invoice"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rentals_payment_check();
