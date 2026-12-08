-- D-084: new staff notice kinds (their own migration: a new enum value can only be used once committed).
ALTER TYPE "StaffNotice" ADD VALUE 'urgent_repair';
ALTER TYPE "StaffNotice" ADD VALUE 'rent_overdue';
ALTER TYPE "StaffNotice" ADD VALUE 'late_fee_charged';
ALTER TYPE "StaffNotice" ADD VALUE 'lease_ending';
ALTER TYPE "StaffNotice" ADD VALUE 'booking_cancelled';
ALTER TYPE "StaffNotice" ADD VALUE 'hold_releasing';
ALTER TYPE "StaffNotice" ADD VALUE 'weekly_moves';
ALTER TYPE "StaffNotice" ADD VALUE 'deposit_to_settle';
ALTER TYPE "StaffNotice" ADD VALUE 'outbox_waiting';
ALTER TYPE "StaffNotice" ADD VALUE 'email_failed';
ALTER TYPE "StaffNotice" ADD VALUE 'agreement_status';
