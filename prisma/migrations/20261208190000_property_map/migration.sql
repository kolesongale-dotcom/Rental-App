-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "geocodedAt" TIMESTAMP(3),
ADD COLUMN     "geocodedFor" TEXT,
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION;


-- A pin must be a real place.
ALTER TABLE "Property" ADD CONSTRAINT "property_map_pin" CHECK (
  ("latitude" IS NULL) = ("longitude" IS NULL)
  AND ("latitude" IS NULL OR ("latitude" BETWEEN -90 AND 90 AND "longitude" BETWEEN -180 AND 180))
);
