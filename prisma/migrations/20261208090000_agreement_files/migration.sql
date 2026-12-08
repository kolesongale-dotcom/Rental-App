-- CreateEnum
CREATE TYPE "AgreementKind" AS ENUM ('long_term', 'short_term');

-- AlterTable
ALTER TABLE "Property" ADD COLUMN     "ltAgreementId" TEXT,
ADD COLUMN     "stAgreementId" TEXT;

-- AlterTable
ALTER TABLE "StayAgreement" ADD COLUMN     "fileId" TEXT,
ADD COLUMN     "fileSha256" TEXT,
ADD COLUMN     "templateId" TEXT;

-- CreateTable
CREATE TABLE "AgreementTemplate" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" "AgreementKind" NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "fileId" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "retiredAt" TIMESTAMP(3),
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgreementTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgreementTemplate_companyId_kind_idx" ON "AgreementTemplate"("companyId", "kind");

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_ltAgreementId_fkey" FOREIGN KEY ("ltAgreementId") REFERENCES "AgreementTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Property" ADD CONSTRAINT "Property_stAgreementId_fkey" FOREIGN KEY ("stAgreementId") REFERENCES "AgreementTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayAgreement" ADD CONSTRAINT "StayAgreement_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "AgreementTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StayAgreement" ADD CONSTRAINT "StayAgreement_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgreementTemplate" ADD CONSTRAINT "AgreementTemplate_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgreementTemplate" ADD CONSTRAINT "AgreementTemplate_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Guards (D-072) ──
ALTER TABLE "AgreementTemplate" ADD CONSTRAINT "agreement_template_values" CHECK (
  char_length(btrim("name")) BETWEEN 1 AND 120
  AND NOT ("isDefault" AND "retiredAt" IS NOT NULL)
);
-- One default per company and kind.
CREATE UNIQUE INDEX "agreement_template_one_default" ON "AgreementTemplate" ("companyId", "kind") WHERE "isDefault";

CREATE OR REPLACE FUNCTION rentals_agreement_template_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Agreement files are kept as a record; retire it instead' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."companyId" IS DISTINCT FROM OLD."companyId" OR NEW."kind" IS DISTINCT FROM OLD."kind" OR NEW."fileId" IS DISTINCT FROM OLD."fileId" THEN
    RAISE EXCEPTION 'An agreement''s file and kind cannot change; upload a new one' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER "AgreementTemplate_guard" BEFORE UPDATE OR DELETE ON "AgreementTemplate" FOR EACH ROW EXECUTE FUNCTION rentals_agreement_template_guard();

-- A property's agreements must be the right kind, from its own company, and not retired when chosen.
CREATE OR REPLACE FUNCTION rentals_property_agreement_check() RETURNS trigger AS $$
DECLARE t RECORD;
BEGIN
  IF NEW."ltAgreementId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."ltAgreementId" IS DISTINCT FROM OLD."ltAgreementId") THEN
    SELECT "companyId", "kind", "retiredAt" INTO t FROM "AgreementTemplate" WHERE "id" = NEW."ltAgreementId";
    IF t."companyId" <> NEW."companyId" OR t."kind" <> 'long_term' OR t."retiredAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Choose a current long-term agreement' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW."stAgreementId" IS NOT NULL AND (TG_OP = 'INSERT' OR NEW."stAgreementId" IS DISTINCT FROM OLD."stAgreementId") THEN
    SELECT "companyId", "kind", "retiredAt" INTO t FROM "AgreementTemplate" WHERE "id" = NEW."stAgreementId";
    IF t."companyId" <> NEW."companyId" OR t."kind" <> 'short_term' OR t."retiredAt" IS NOT NULL THEN
      RAISE EXCEPTION 'Choose a current short-term agreement' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Property_agreement_check" BEFORE INSERT OR UPDATE OF "ltAgreementId", "stAgreementId" ON "Property" FOR EACH ROW EXECUTE FUNCTION rentals_property_agreement_check();

-- A stay agreement's attached file is all-or-nothing and frozen like its text.
ALTER TABLE "StayAgreement" ADD CONSTRAINT "stay_agreement_file" CHECK (
  ("fileId" IS NULL) = ("fileSha256" IS NULL) AND ("fileSha256" IS NULL OR char_length("fileSha256") = 64)
);
CREATE OR REPLACE FUNCTION rentals_stay_agreement_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Agreements are kept as a record' USING ERRCODE = 'P0001';
  END IF;
  IF NEW."companyId" IS DISTINCT FROM OLD."companyId" OR NEW."propertyId" IS DISTINCT FROM OLD."propertyId"
     OR NEW."reservationId" IS DISTINCT FROM OLD."reservationId" OR NEW."version" IS DISTINCT FROM OLD."version"
     OR NEW."terms" IS DISTINCT FROM OLD."terms" OR NEW."termsHash" IS DISTINCT FROM OLD."termsHash"
     OR NEW."templateId" IS DISTINCT FROM OLD."templateId" OR NEW."fileId" IS DISTINCT FROM OLD."fileId"
     OR NEW."fileSha256" IS DISTINCT FROM OLD."fileSha256"
     OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
    RAISE EXCEPTION 'An agreement''s text cannot change; issue a new version' USING ERRCODE = 'P0001';
  END IF;
  IF OLD."status" <> 'pending' AND (NEW IS DISTINCT FROM OLD) THEN
    RAISE EXCEPTION 'A % agreement cannot change', OLD."status" USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;
