-- CreateEnum
CREATE TYPE "BillingInterval" AS ENUM ('month', 'week', 'year');

-- CreateEnum
CREATE TYPE "BillingStrategy" AS ENUM ('advance', 'arrears');

-- CreateEnum
CREATE TYPE "LeaseStatus" AS ENUM ('active', 'expired', 'terminated', 'renewed');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('draft', 'settled');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('pending', 'partial', 'paid', 'void');

-- CreateEnum
CREATE TYPE "InvoiceKind" AS ENUM ('rent', 'manual');

-- CreateEnum
CREATE TYPE "InvoiceLineKind" AS ENUM ('rent', 'late_fee', 'fee', 'other');

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "phone" TEXT;

-- AlterTable
ALTER TABLE "Unit" ADD COLUMN     "description" TEXT,
ADD COLUMN     "notes" TEXT;

-- CreateTable
CREATE TABLE "UnitRate" (
    "id" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "interval" "BillingInterval" NOT NULL DEFAULT 'month',
    "intervalCount" INTEGER NOT NULL DEFAULT 1,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UnitRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "dateOfBirth" DATE,
    "emergencyContactName" TEXT,
    "emergencyContactPhone" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lease" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "primaryTenantId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "rentCents" INTEGER NOT NULL,
    "billingInterval" "BillingInterval" NOT NULL DEFAULT 'month',
    "billingCount" INTEGER NOT NULL DEFAULT 1,
    "billingStrategy" "BillingStrategy" NOT NULL DEFAULT 'advance',
    "dueDay" INTEGER NOT NULL DEFAULT 1,
    "prorate" BOOLEAN NOT NULL DEFAULT true,
    "depositCents" INTEGER NOT NULL DEFAULT 0,
    "depositReceivedOn" DATE,
    "paymentLinkUrl" TEXT,
    "status" "LeaseStatus" NOT NULL DEFAULT 'active',
    "previousLeaseId" TEXT,
    "terminationDate" DATE,
    "moveOutReason" TEXT,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Lease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeaseTenant" (
    "leaseId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeaseTenant_pkey" PRIMARY KEY ("leaseId","tenantId")
);

-- CreateTable
CREATE TABLE "Occupant" (
    "id" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "relationship" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Occupant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DepositSettlement" (
    "id" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "status" "SettlementStatus" NOT NULL DEFAULT 'draft',
    "heldCents" INTEGER NOT NULL,
    "refundCents" INTEGER NOT NULL,
    "settledOn" DATE NOT NULL,
    "refundReference" TEXT,
    "notes" TEXT,
    "settledById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DepositSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DepositDeduction" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "description" TEXT,
    "amountCents" INTEGER NOT NULL,

    CONSTRAINT "DepositDeduction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "leaseId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "kind" "InvoiceKind" NOT NULL DEFAULT 'rent',
    "periodStart" DATE,
    "periodEnd" DATE,
    "issueDate" DATE NOT NULL,
    "dueDate" DATE NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'pending',
    "totalCents" INTEGER NOT NULL,
    "paidCents" INTEGER NOT NULL DEFAULT 0,
    "paymentLinkUrl" TEXT,
    "memo" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "voidedById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceLine" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "kind" "InvoiceLineKind" NOT NULL,
    "description" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceAdjustment" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InvoiceAdjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Counter" (
    "companyId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Counter_pkey" PRIMARY KEY ("companyId","key")
);

-- CreateIndex
CREATE INDEX "UnitRate_unitId_effectiveFrom_idx" ON "UnitRate"("unitId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "Tenant_companyId_lastName_idx" ON "Tenant"("companyId", "lastName");

-- CreateIndex
CREATE UNIQUE INDEX "Lease_previousLeaseId_key" ON "Lease"("previousLeaseId");

-- CreateIndex
CREATE INDEX "Lease_companyId_status_idx" ON "Lease"("companyId", "status");

-- CreateIndex
CREATE INDEX "Lease_propertyId_idx" ON "Lease"("propertyId");

-- CreateIndex
CREATE INDEX "Lease_unitId_idx" ON "Lease"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "Lease_companyId_reference_key" ON "Lease"("companyId", "reference");

-- CreateIndex
CREATE INDEX "LeaseTenant_tenantId_idx" ON "LeaseTenant"("tenantId");

-- CreateIndex
CREATE INDEX "Occupant_leaseId_idx" ON "Occupant"("leaseId");

-- CreateIndex
CREATE UNIQUE INDEX "DepositSettlement_leaseId_key" ON "DepositSettlement"("leaseId");

-- CreateIndex
CREATE INDEX "DepositDeduction_settlementId_idx" ON "DepositDeduction"("settlementId");

-- CreateIndex
CREATE INDEX "Invoice_companyId_status_dueDate_idx" ON "Invoice"("companyId", "status", "dueDate");

-- CreateIndex
CREATE INDEX "Invoice_propertyId_idx" ON "Invoice"("propertyId");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_companyId_number_key" ON "Invoice"("companyId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_leaseId_periodStart_key" ON "Invoice"("leaseId", "periodStart");

-- CreateIndex
CREATE INDEX "InvoiceLine_invoiceId_idx" ON "InvoiceLine"("invoiceId");

-- CreateIndex
CREATE INDEX "InvoiceAdjustment_invoiceId_idx" ON "InvoiceAdjustment"("invoiceId");

-- AddForeignKey
ALTER TABLE "UnitRate" ADD CONSTRAINT "UnitRate_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_primaryTenantId_fkey" FOREIGN KEY ("primaryTenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_previousLeaseId_fkey" FOREIGN KEY ("previousLeaseId") REFERENCES "Lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseTenant" ADD CONSTRAINT "LeaseTenant_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeaseTenant" ADD CONSTRAINT "LeaseTenant_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Occupant" ADD CONSTRAINT "Occupant_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepositSettlement" ADD CONSTRAINT "DepositSettlement_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DepositDeduction" ADD CONSTRAINT "DepositDeduction_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "DepositSettlement"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_leaseId_fkey" FOREIGN KEY ("leaseId") REFERENCES "Lease"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceAdjustment" ADD CONSTRAINT "InvoiceAdjustment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Counter" ADD CONSTRAINT "Counter_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Database guards for long-term money and occupancy (brief §8.5; DECISIONS D-035).

-- One active lease per unit. Co-tenants join the same lease.
CREATE UNIQUE INDEX "Lease_one_active_per_unit" ON "Lease"("unitId") WHERE "status" = 'active';

-- Append-only rows: no UPDATE or DELETE.
CREATE OR REPLACE FUNCTION rentals_reject_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows are append-only (% refused)', TG_TABLE_NAME, TG_OP USING ERRCODE = 'P0001';
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER "InvoiceLine_append_only" BEFORE UPDATE OR DELETE ON "InvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION rentals_reject_change();
CREATE TRIGGER "InvoiceAdjustment_append_only" BEFORE UPDATE OR DELETE ON "InvoiceAdjustment"
  FOR EACH ROW EXECUTE FUNCTION rentals_reject_change();
CREATE TRIGGER "Invoice_no_delete" BEFORE DELETE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION rentals_reject_change();

-- Invoices: identity and dates never change; a void invoice stays void.
CREATE OR REPLACE FUNCTION rentals_invoice_guard() RETURNS trigger AS $$
BEGIN
  IF NEW."companyId" IS DISTINCT FROM OLD."companyId"
     OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
     OR NEW."leaseId" IS DISTINCT FROM OLD."leaseId"
     OR NEW."number" IS DISTINCT FROM OLD."number"
     OR NEW."kind" IS DISTINCT FROM OLD."kind"
     OR NEW."periodStart" IS DISTINCT FROM OLD."periodStart"
     OR NEW."periodEnd" IS DISTINCT FROM OLD."periodEnd"
     OR NEW."issueDate" IS DISTINCT FROM OLD."issueDate"
     OR NEW."dueDate" IS DISTINCT FROM OLD."dueDate" THEN
    RAISE EXCEPTION 'Invoice % identity, period and dates cannot change', OLD."number" USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" = 'void' AND NEW."status" <> 'void' THEN
    RAISE EXCEPTION 'Invoice % is void and cannot be reopened', OLD."number" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Invoice_guard" BEFORE UPDATE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION rentals_invoice_guard();

-- The cached total must equal lines + adjustments when the transaction commits.
CREATE OR REPLACE FUNCTION rentals_invoice_total_check() RETURNS trigger AS $$
DECLARE
  inv_id text;
  expected bigint;
  cached bigint;
BEGIN
  inv_id := CASE WHEN TG_TABLE_NAME = 'Invoice' THEN NEW."id" ELSE NEW."invoiceId" END;
  SELECT "totalCents" INTO cached FROM "Invoice" WHERE "id" = inv_id;
  SELECT COALESCE((SELECT SUM("amountCents") FROM "InvoiceLine" WHERE "invoiceId" = inv_id), 0)
       + COALESCE((SELECT SUM("amountCents") FROM "InvoiceAdjustment" WHERE "invoiceId" = inv_id), 0)
    INTO expected;
  IF cached IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'Invoice total % does not equal lines + adjustments %', cached, expected USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER "Invoice_total_check" AFTER INSERT OR UPDATE ON "Invoice"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rentals_invoice_total_check();
CREATE CONSTRAINT TRIGGER "InvoiceLine_total_check" AFTER INSERT ON "InvoiceLine"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rentals_invoice_total_check();
CREATE CONSTRAINT TRIGGER "InvoiceAdjustment_total_check" AFTER INSERT ON "InvoiceAdjustment"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION rentals_invoice_total_check();

-- Sanity checks on amounts and terms.
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_amount_nonneg" CHECK ("amountCents" >= 0);
ALTER TABLE "Lease" ADD CONSTRAINT "Lease_terms_valid" CHECK (
  "rentCents" >= 0 AND "depositCents" >= 0 AND "billingCount" BETWEEN 1 AND 12 AND "dueDay" BETWEEN 1 AND 31
  AND ("endDate" IS NULL OR "endDate" >= "startDate"));
ALTER TABLE "UnitRate" ADD CONSTRAINT "UnitRate_amount_nonneg" CHECK ("amountCents" >= 0 AND "intervalCount" BETWEEN 1 AND 12);
