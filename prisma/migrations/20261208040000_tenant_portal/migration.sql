-- CreateEnum
CREATE TYPE "TenantAccountStatus" AS ENUM ('invited', 'active', 'disabled');

-- CreateEnum
CREATE TYPE "TenantTokenKind" AS ENUM ('invite', 'reset');

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "paymentId" TEXT;

-- CreateTable
CREATE TABLE "TenantAccount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "status" "TenantAccountStatus" NOT NULL DEFAULT 'invited',
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "invitedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "invitedById" TEXT,
    "activatedAt" TIMESTAMP(3),
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantSession" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TenantSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TenantToken" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "kind" "TenantTokenKind" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TenantToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TenantAccount_tenantId_key" ON "TenantAccount"("tenantId");

-- CreateIndex
CREATE UNIQUE INDEX "TenantAccount_email_key" ON "TenantAccount"("email");

-- CreateIndex
CREATE UNIQUE INDEX "TenantSession_tokenHash_key" ON "TenantSession"("tokenHash");

-- CreateIndex
CREATE INDEX "TenantSession_accountId_idx" ON "TenantSession"("accountId");

-- CreateIndex
CREATE INDEX "TenantSession_expiresAt_idx" ON "TenantSession"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "TenantToken_tokenHash_key" ON "TenantToken"("tokenHash");

-- CreateIndex
CREATE INDEX "TenantToken_accountId_idx" ON "TenantToken"("accountId");

-- CreateIndex
CREATE INDEX "Document_paymentId_idx" ON "Document"("paymentId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantAccount" ADD CONSTRAINT "TenantAccount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantAccount" ADD CONSTRAINT "TenantAccount_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantSession" ADD CONSTRAINT "TenantSession_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TenantAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TenantToken" ADD CONSTRAINT "TenantToken_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TenantAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A document still belongs to exactly one owner (now also a payment, for proof the tenant sends).
ALTER TABLE "Document" DROP CONSTRAINT "Document_one_owner";
ALTER TABLE "Document" ADD CONSTRAINT "Document_one_owner" CHECK (
  (("tenantId" IS NOT NULL)::int + ("leaseId" IS NOT NULL)::int + ("ticketId" IS NOT NULL)::int
   + ("expenseId" IS NOT NULL)::int + ("paymentId" IS NOT NULL)::int) <= 1
  AND ("tenantId" IS NOT NULL OR "leaseId" IS NOT NULL OR "ticketId" IS NOT NULL OR "expenseId" IS NOT NULL
       OR "paymentId" IS NOT NULL OR "propertyId" IS NOT NULL));

-- Portal emails are stored lower-case so sign-in is case-insensitive.
ALTER TABLE "TenantAccount" ADD CONSTRAINT "TenantAccount_email_lower" CHECK ("email" = lower("email"));
ALTER TABLE "TenantAccount" ADD CONSTRAINT "TenantAccount_active_has_password" CHECK ("status" <> 'active' OR "passwordHash" IS NOT NULL);
