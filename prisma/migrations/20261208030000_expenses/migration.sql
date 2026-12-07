-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('active', 'voided');

-- CreateEnum
CREATE TYPE "RecurrenceUnit" AS ENUM ('week', 'month', 'year');

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "expenseId" TEXT;

-- CreateTable
CREATE TABLE "ExpenseCategory" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scheduleELine" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT,
    "categoryId" TEXT NOT NULL,
    "recurringExpenseId" TEXT,
    "incurredOn" DATE NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "vendor" TEXT,
    "description" TEXT,
    "notes" TEXT,
    "reference" TEXT,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'active',
    "createdById" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidedById" TEXT,
    "voidReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringExpense" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "unitId" TEXT,
    "categoryId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "vendor" TEXT,
    "description" TEXT,
    "everyCount" INTEGER NOT NULL DEFAULT 1,
    "everyUnit" "RecurrenceUnit" NOT NULL DEFAULT 'month',
    "startDate" DATE NOT NULL,
    "endDate" DATE,
    "nextDueOn" DATE,
    "occurrences" INTEGER NOT NULL DEFAULT 0,
    "pausedAt" TIMESTAMP(3),
    "createdById" TEXT,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringExpense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCategory_companyId_name_key" ON "ExpenseCategory"("companyId", "name");

-- CreateIndex
CREATE INDEX "Expense_companyId_incurredOn_idx" ON "Expense"("companyId", "incurredOn");

-- CreateIndex
CREATE INDEX "Expense_propertyId_incurredOn_idx" ON "Expense"("propertyId", "incurredOn");

-- CreateIndex
CREATE INDEX "Expense_categoryId_idx" ON "Expense"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_recurringExpenseId_incurredOn_key" ON "Expense"("recurringExpenseId", "incurredOn");

-- CreateIndex
CREATE INDEX "RecurringExpense_companyId_nextDueOn_idx" ON "RecurringExpense"("companyId", "nextDueOn");

-- CreateIndex
CREATE INDEX "RecurringExpense_propertyId_idx" ON "RecurringExpense"("propertyId");

-- CreateIndex
CREATE INDEX "Document_expenseId_idx" ON "Document"("expenseId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_recurringExpenseId_fkey" FOREIGN KEY ("recurringExpenseId") REFERENCES "RecurringExpense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "Unit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "ExpenseCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Guards (money rows): positive amounts, sane recurrence, one document owner.
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_amount_positive" CHECK ("amountCents" > 0);
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_void_complete" CHECK (("status" = 'voided') = ("voidedAt" IS NOT NULL));
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_amount_positive" CHECK ("amountCents" > 0);
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_every" CHECK ("everyCount" BETWEEN 1 AND 24);
ALTER TABLE "RecurringExpense" ADD CONSTRAINT "RecurringExpense_dates" CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
ALTER TABLE "ExpenseCategory" ADD CONSTRAINT "ExpenseCategory_line" CHECK ("scheduleELine" IS NULL OR "scheduleELine" BETWEEN 5 AND 19);

ALTER TABLE "Document" DROP CONSTRAINT "Document_one_owner";
ALTER TABLE "Document" ADD CONSTRAINT "Document_one_owner" CHECK (
  (("tenantId" IS NOT NULL)::int + ("leaseId" IS NOT NULL)::int + ("ticketId" IS NOT NULL)::int + ("expenseId" IS NOT NULL)::int) <= 1
  AND ("tenantId" IS NOT NULL OR "leaseId" IS NOT NULL OR "ticketId" IS NOT NULL OR "expenseId" IS NOT NULL OR "propertyId" IS NOT NULL));

-- Expenses can't be deleted, and what was spent, when and where never changes; only a void (once) and descriptive fields.
CREATE OR REPLACE FUNCTION rentals_expense_guard() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'expenses are never deleted; void instead' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."amountCents" <> OLD."amountCents" OR NEW."incurredOn" <> OLD."incurredOn" OR NEW."propertyId" <> OLD."propertyId"
     OR NEW."companyId" <> OLD."companyId" OR NEW."recurringExpenseId" IS DISTINCT FROM OLD."recurringExpenseId" THEN
    RAISE EXCEPTION 'expense amount, date and property never change; void and record again' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status" = 'voided' AND (NEW."status" <> 'voided' OR NEW."voidedAt" <> OLD."voidedAt") THEN
    RAISE EXCEPTION 'a voided expense stays voided' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER expense_guard BEFORE UPDATE OR DELETE ON "Expense" FOR EACH ROW EXECUTE FUNCTION rentals_expense_guard();
