-- CreateEnum
CREATE TYPE "NotificationAudience" AS ENUM ('staff', 'tenant', 'guest');


-- AlterTable
ALTER TABLE "User" ALTER COLUMN "emailNotices" SET DEFAULT ARRAY['urgent_repair']::"StaffNotice"[];

-- AlterTable
ALTER TABLE "OutboundEmail" ADD COLUMN     "copyHref" TEXT,
ADD COLUMN     "copyReservationId" TEXT,
ADD COLUMN     "copyTenantId" TEXT;

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "audience" "NotificationAudience" NOT NULL,
    "userId" TEXT,
    "tenantId" TEXT,
    "reservationId" TEXT,
    "propertyId" TEXT,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "href" TEXT,
    "emailed" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "dedupeKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_tenantId_createdAt_idx" ON "Notification"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "Notification_reservationId_createdAt_idx" ON "Notification"("reservationId", "createdAt");

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- D-084: one recipient, matching the audience.
ALTER TABLE "Notification" ADD CONSTRAINT "notification_recipient" CHECK (
  ("audience" = 'staff' AND "userId" IS NOT NULL AND "tenantId" IS NULL AND "reservationId" IS NULL) OR
  ("audience" = 'tenant' AND "tenantId" IS NOT NULL AND "userId" IS NULL AND "reservationId" IS NULL) OR
  ("audience" = 'guest' AND "reservationId" IS NOT NULL AND "userId" IS NULL AND "tenantId" IS NULL)
);

-- D-084: notices show in the app; email is opt-in per kind, urgent repairs on by default.
UPDATE "User" SET "emailNotices" = ARRAY['urgent_repair']::"StaffNotice"[];
