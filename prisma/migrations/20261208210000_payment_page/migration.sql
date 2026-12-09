-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "paymentPageNote" TEXT;

-- CreateTable
CREATE TABLE "PaymentOption" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "url" TEXT,
    "instructions" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentOption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentOption_companyId_position_idx" ON "PaymentOption"("companyId", "position");

-- AddForeignKey
ALTER TABLE "PaymentOption" ADD CONSTRAINT "PaymentOption_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- An option needs a name and something to do: a web link (https) or written instructions.
ALTER TABLE "PaymentOption" ADD CONSTRAINT "payment_option_values" CHECK (
  length("label") BETWEEN 1 AND 60
  AND ("url" IS NOT NULL OR "instructions" IS NOT NULL)
  AND ("url" IS NULL OR "url" ~ '^https://')
  AND "position" >= 0
);
