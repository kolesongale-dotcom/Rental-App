-- CreateEnum
CREATE TYPE "LateFeeType" AS ENUM ('none', 'flat', 'percent');

-- AlterEnum
ALTER TYPE "ReminderType" ADD VALUE 'late_fee';

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "lateFeeAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lateFeeGraceDays" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "lateFeeType" "LateFeeType" NOT NULL DEFAULT 'none',
ADD COLUMN     "lateFeesSince" DATE;

-- AlterTable
ALTER TABLE "Lease" ADD COLUMN     "lateFeeAmount" INTEGER,
ADD COLUMN     "lateFeeGraceDays" INTEGER,
ADD COLUMN     "lateFeeType" "LateFeeType",
ADD COLUMN     "lateFeesSince" DATE;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "lateFeeOn" DATE;


-- ── Guards (D-073) ──
-- (Each branch tests NOT NULL first: a CHECK that evaluates to NULL passes.)
-- Sensible values: flat up to $10,000; percent up to 100% (in basis points); grace 0 to 60 days.
ALTER TABLE "Company" ADD CONSTRAINT "company_late_fee_values" CHECK (
  "lateFeeAmount" >= 0 AND "lateFeeGraceDays" BETWEEN 0 AND 60
  AND ("lateFeeType" <> 'flat' OR "lateFeeAmount" BETWEEN 1 AND 1000000)
  AND ("lateFeeType" <> 'percent' OR "lateFeeAmount" BETWEEN 1 AND 10000)
);
ALTER TABLE "Lease" ADD CONSTRAINT "lease_late_fee_values" CHECK (
  ("lateFeeType" IS NULL AND "lateFeeAmount" IS NULL AND "lateFeeGraceDays" IS NULL)
  OR ("lateFeeType" = 'none')
  OR ("lateFeeType" = 'flat' AND "lateFeeAmount" IS NOT NULL AND "lateFeeGraceDays" IS NOT NULL
      AND "lateFeeAmount" BETWEEN 1 AND 1000000 AND "lateFeeGraceDays" BETWEEN 0 AND 60)
  OR ("lateFeeType" = 'percent' AND "lateFeeAmount" IS NOT NULL AND "lateFeeGraceDays" IS NOT NULL
      AND "lateFeeAmount" BETWEEN 1 AND 10000 AND "lateFeeGraceDays" BETWEEN 0 AND 60)
);

-- An invoice gets at most one automatic late fee: once marked, the mark never changes.
CREATE OR REPLACE FUNCTION rentals_invoice_late_fee_once() RETURNS trigger AS $$
BEGIN
  IF OLD."lateFeeOn" IS NOT NULL AND NEW."lateFeeOn" IS DISTINCT FROM OLD."lateFeeOn" THEN
    RAISE EXCEPTION 'An invoice''s late fee mark cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Invoice_late_fee_once" BEFORE UPDATE OF "lateFeeOn" ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION rentals_invoice_late_fee_once();
