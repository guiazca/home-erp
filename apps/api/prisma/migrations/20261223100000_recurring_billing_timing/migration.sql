-- CreateEnum
CREATE TYPE "BillingTiming" AS ENUM ('ADVANCE', 'ARREARS');

-- AlterTable
ALTER TABLE "recurring_rules" ADD COLUMN "billingTiming" "BillingTiming" NOT NULL DEFAULT 'ADVANCE';
