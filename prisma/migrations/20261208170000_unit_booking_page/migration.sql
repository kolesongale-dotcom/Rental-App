-- AlterTable
ALTER TABLE "Listing" ADD COLUMN     "activities" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "additionalInfo" TEXT,
ADD COLUMN     "bedroomDetails" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "contactEmail" TEXT,
ADD COLUMN     "contactName" TEXT,
ADD COLUMN     "contactPhone" TEXT,
ADD COLUMN     "features" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "petDepositCents" INTEGER,
ADD COLUMN     "petsAllowed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shortStayDepositCents" INTEGER;

-- CreateTable
CREATE TABLE "ListingPhoto" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "caption" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ListingPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ListingPhoto_listingId_position_idx" ON "ListingPhoto"("listingId", "position");

-- AddForeignKey
ALTER TABLE "ListingPhoto" ADD CONSTRAINT "ListingPhoto_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "Listing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ListingPhoto" ADD CONSTRAINT "ListingPhoto_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- D-085 guards.
ALTER TABLE "Listing" ADD CONSTRAINT "listing_page_values" CHECK (
  ("petDepositCents" IS NULL OR "petDepositCents" >= 0)
  AND ("shortStayDepositCents" IS NULL OR "shortStayDepositCents" >= 0)
  AND jsonb_typeof("bedroomDetails") = 'array'
);
ALTER TABLE "ListingPhoto" ADD CONSTRAINT "listing_photo_position" CHECK ("position" >= 0);

-- D-085: minimum/maximum stay, advance notice and the booking window are gone from the
-- forms. Set them to "no limit" so nothing hidden keeps blocking requests.
UPDATE "Listing" SET "minStay" = 1, "maxStay" = NULL, "advanceNoticeHours" = 0, "bookingWindowDays" = 730;
UPDATE "RatePlan" SET "minStay" = NULL, "maxStay" = NULL;
UPDATE "SeasonalRate" SET "minStay" = NULL;

-- The booking page's title is the unit name.
UPDATE "Listing" l SET "title" = u."name" FROM "Unit" u WHERE u."id" = l."unitId";
