-- CreateEnum
CREATE TYPE "ListingStatus" AS ENUM ('draft', 'published', 'paused', 'archived');

-- CreateEnum
CREATE TYPE "BookingMode" AS ENUM ('instant', 'request');

-- CreateEnum
CREATE TYPE "RatePlanStatus" AS ENUM ('active', 'inactive');

-- CreateEnum
CREATE TYPE "FeeType" AS ENUM ('cleaning', 'pet', 'extra_guest', 'other');

-- CreateEnum
CREATE TYPE "FeeCalc" AS ENUM ('fixed', 'per_night', 'per_guest', 'percentage');

-- CreateEnum
CREATE TYPE "CancellationType" AS ENUM ('flexible', 'moderate', 'strict', 'custom');

-- CreateEnum
CREATE TYPE "BlockReason" AS ENUM ('reservation', 'quote_hold', 'owner_block', 'preparation', 'maintenance');

-- CreateEnum
CREATE TYPE "BlockSource" AS ENUM ('direct', 'operator');

-- CreateEnum
CREATE TYPE "BlockStatus" AS ENUM ('active', 'released', 'expired');

-- CreateTable
CREATE TABLE "Listing" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "subtitle" TEXT,
    "description" TEXT,
    "status" "ListingStatus" NOT NULL DEFAULT 'draft',
    "bookingMode" "BookingMode" NOT NULL DEFAULT 'instant',
    "baseNightlyCents" INTEGER NOT NULL DEFAULT 0,
    "securityDepositCents" INTEGER NOT NULL DEFAULT 0,
    "minStay" INTEGER NOT NULL DEFAULT 1,
    "maxStay" INTEGER,
    "advanceNoticeHours" INTEGER NOT NULL DEFAULT 24,
    "bookingWindowDays" INTEGER NOT NULL DEFAULT 365,
    "checkInTime" TEXT NOT NULL DEFAULT '16:00',
    "checkOutTime" TEXT NOT NULL DEFAULT '10:00',
    "houseRules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "amenities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "paymentLinkUrl" TEXT,
    "paymentDueHours" INTEGER NOT NULL DEFAULT 48,
    "cancellationPolicyId" TEXT,
    "isSample" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Listing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RatePlan" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "RatePlanStatus" NOT NULL DEFAULT 'active',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "baseNightlyCents" INTEGER NOT NULL,
    "minStay" INTEGER,
    "maxStay" INTEGER,
    "weeklyDiscountBps" INTEGER NOT NULL DEFAULT 0,
    "monthlyDiscountBps" INTEGER NOT NULL DEFAULT 0,
    "cancellationPolicyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RatePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SeasonalRate" (
    "id" TEXT NOT NULL,
    "ratePlanId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "nightlyCents" INTEGER,
    "adjustmentBps" INTEGER,
    "minStay" INTEGER,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SeasonalRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Fee" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "feeType" "FeeType" NOT NULL DEFAULT 'other',
    "calc" "FeeCalc" NOT NULL DEFAULT 'fixed',
    "amountCents" INTEGER NOT NULL DEFAULT 0,
    "percentBps" INTEGER NOT NULL DEFAULT 0,
    "taxable" BOOLEAN NOT NULL DEFAULT true,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Fee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaxRule" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "jurisdiction" TEXT,
    "registrationNo" TEXT,
    "rateBps" INTEGER NOT NULL,
    "inclusive" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaxRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CancellationPolicy" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "CancellationType" NOT NULL DEFAULT 'moderate',
    "summary" TEXT NOT NULL,
    "fullTerms" TEXT,
    "freeCancelHours" INTEGER NOT NULL DEFAULT 120,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CancellationPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarBlock" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "listingId" TEXT,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "reason" "BlockReason" NOT NULL,
    "source" "BlockSource" NOT NULL DEFAULT 'operator',
    "status" "BlockStatus" NOT NULL DEFAULT 'active',
    "reservationId" TEXT,
    "notes" TEXT,
    "createdById" TEXT,
    "releasedAt" TIMESTAMP(3),
    "releasedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarBlock_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Listing_companyId_status_idx" ON "Listing"("companyId", "status");

-- CreateIndex
CREATE INDEX "Listing_unitId_idx" ON "Listing"("unitId");

-- CreateIndex
CREATE UNIQUE INDEX "Listing_companyId_slug_key" ON "Listing"("companyId", "slug");

-- CreateIndex
CREATE INDEX "RatePlan_listingId_idx" ON "RatePlan"("listingId");

-- CreateIndex
CREATE INDEX "SeasonalRate_ratePlanId_idx" ON "SeasonalRate"("ratePlanId");

-- CreateIndex
CREATE INDEX "Fee_listingId_idx" ON "Fee"("listingId");

-- CreateIndex
CREATE INDEX "TaxRule_listingId_idx" ON "TaxRule"("listingId");

-- CreateIndex
CREATE INDEX "CancellationPolicy_companyId_idx" ON "CancellationPolicy"("companyId");

-- CreateIndex
CREATE INDEX "CalendarBlock_companyId_unitId_startDate_idx" ON "CalendarBlock"("companyId", "unitId", "startDate");

-- CreateIndex
CREATE INDEX "CalendarBlock_propertyId_idx" ON "CalendarBlock"("propertyId");

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Listing" ADD CONSTRAINT "Listing_cancellationPolicyId_fkey" FOREIGN KEY ("cancellationPolicyId") REFERENCES "CancellationPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatePlan" ADD CONSTRAINT "RatePlan_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RatePlan" ADD CONSTRAINT "RatePlan_cancellationPolicyId_fkey" FOREIGN KEY ("cancellationPolicyId") REFERENCES "CancellationPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeasonalRate" ADD CONSTRAINT "SeasonalRate_ratePlanId_fkey" FOREIGN KEY ("ratePlanId") REFERENCES "RatePlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Fee" ADD CONSTRAINT "Fee_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaxRule" ADD CONSTRAINT "TaxRule_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CancellationPolicy" ADD CONSTRAINT "CancellationPolicy_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarBlock" ADD CONSTRAINT "CalendarBlock_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarBlock" ADD CONSTRAINT "CalendarBlock_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarBlock" ADD CONSTRAINT "CalendarBlock_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarBlock" ADD CONSTRAINT "CalendarBlock_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ───────── Guards (D-062) ─────────
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- No double bookings: two active holds on one unit may never share a night.
ALTER TABLE "CalendarBlock" ADD CONSTRAINT "calendar_block_dates" CHECK ("endDate" > "startDate");
ALTER TABLE "CalendarBlock" ADD CONSTRAINT "calendar_block_no_overlap"
  EXCLUDE USING gist ("unitId" WITH =, daterange("startDate", "endDate", '[)') WITH &&) WHERE (status = 'active');

-- One current listing per unit (archived and deleted ones are history).
CREATE UNIQUE INDEX "listing_one_per_unit" ON "Listing" ("unitId") WHERE "deletedAt" IS NULL AND status <> 'archived';
ALTER TABLE "Listing" ADD CONSTRAINT "listing_values" CHECK (
  "baseNightlyCents" >= 0 AND "securityDepositCents" >= 0 AND "minStay" >= 1
  AND ("maxStay" IS NULL OR "maxStay" >= "minStay")
  AND "advanceNoticeHours" >= 0 AND "bookingWindowDays" >= 1 AND "paymentDueHours" >= 1
  AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
);

-- One default plan per listing.
CREATE UNIQUE INDEX "rate_plan_one_default" ON "RatePlan" ("listingId") WHERE "isDefault";
ALTER TABLE "RatePlan" ADD CONSTRAINT "rate_plan_values" CHECK (
  "baseNightlyCents" >= 0
  AND ("minStay" IS NULL OR "minStay" >= 1)
  AND ("maxStay" IS NULL OR "maxStay" >= COALESCE("minStay", 1))
  AND "weeklyDiscountBps" BETWEEN 0 AND 9000 AND "monthlyDiscountBps" BETWEEN 0 AND 9000
);

-- A season sets a fixed price or a percentage change, never both.
ALTER TABLE "SeasonalRate" ADD CONSTRAINT "seasonal_rate_values" CHECK (
  "endDate" > "startDate"
  AND (("nightlyCents" IS NOT NULL) <> ("adjustmentBps" IS NOT NULL))
  AND ("nightlyCents" IS NULL OR "nightlyCents" >= 0)
  AND ("adjustmentBps" IS NULL OR "adjustmentBps" BETWEEN -9000 AND 50000)
  AND ("minStay" IS NULL OR "minStay" >= 1)
);

ALTER TABLE "Fee" ADD CONSTRAINT "fee_values" CHECK ("amountCents" >= 0 AND "percentBps" BETWEEN 0 AND 10000);
ALTER TABLE "TaxRule" ADD CONSTRAINT "tax_rule_values" CHECK ("rateBps" BETWEEN 0 AND 5000);
ALTER TABLE "CancellationPolicy" ADD CONSTRAINT "cancellation_policy_values" CHECK ("freeCancelHours" >= 0);
