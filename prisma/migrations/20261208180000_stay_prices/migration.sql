-- AlterTable
ALTER TABLE "Listing" ADD COLUMN     "changeoverFrom" TEXT,
ADD COLUMN     "changeoverOn" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "changeoverTo" TEXT,
ADD COLUMN     "checkInWeekday" INTEGER,
ADD COLUMN     "checkOutWeekday" INTEGER,
ADD COLUMN     "monthlyCents" INTEGER;

-- CreateTable
CREATE TABLE "StayPrice" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StayPrice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StayPrice_listingId_startDate_idx" ON "StayPrice"("listingId", "startDate");

-- AddForeignKey
ALTER TABLE "StayPrice" ADD CONSTRAINT "StayPrice_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- D-085 step 2 guards.
ALTER TABLE "StayPrice" ADD CONSTRAINT "stay_price_values" CHECK ("endDate" > "startDate" AND "totalCents" >= 0);
-- Price ranges on one unit never share a night.
ALTER TABLE "StayPrice" ADD CONSTRAINT "stay_price_no_overlap" EXCLUDE USING gist ("listingId" WITH =, daterange("startDate", "endDate") WITH &&);
ALTER TABLE "Listing" ADD CONSTRAINT "listing_price_rules" CHECK (
  ("monthlyCents" IS NULL OR "monthlyCents" >= 0)
  AND ("checkInWeekday" IS NULL OR "checkInWeekday" BETWEEN 0 AND 6)
  AND ("checkOutWeekday" IS NULL OR "checkOutWeekday" BETWEEN 0 AND 6)
  AND ("changeoverFrom" IS NULL OR "changeoverFrom" ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$')
  AND ("changeoverTo" IS NULL OR "changeoverTo" ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$')
  AND (NOT "changeoverOn" OR ("checkInWeekday" IS NOT NULL AND "checkOutWeekday" IS NOT NULL))
);

-- Rate plans are retired: keep the default plan's nightly rate as the unit's nightly price.
UPDATE "Listing" l SET "baseNightlyCents" = p."baseNightlyCents"
FROM "RatePlan" p
WHERE p."listingId" = l."id" AND p."isDefault" AND p."status" = 'active' AND l."baseNightlyCents" = 0;
