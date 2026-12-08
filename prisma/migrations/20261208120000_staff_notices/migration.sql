-- CreateEnum
CREATE TYPE "StaffNotice" AS ENUM ('new_booking', 'guest_message', 'tenant_payment', 'repair_request');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "emailNotices" "StaffNotice"[] DEFAULT ARRAY['new_booking', 'guest_message', 'tenant_payment', 'repair_request']::"StaffNotice"[];

