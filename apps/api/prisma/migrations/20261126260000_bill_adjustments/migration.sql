-- What a person decided about money returned on a paid service bill (decision C7-C). Additive.
ALTER TYPE "DiscrepancyType" ADD VALUE 'SETTLEMENT_PENDING';

CREATE TYPE "BillAdjustmentKind" AS ENUM ('REDUCTION', 'REOPENED');

CREATE TABLE "bill_adjustments" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "kind" "BillAdjustmentKind" NOT NULL,
    "amount" DECIMAL(20,6) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,
    "revokedAt" TIMESTAMPTZ(6),
    "revokedById" UUID,
    "revokeReason" TEXT,

    CONSTRAINT "bill_adjustments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bill_adjustments_amount_positive" CHECK ("amount" > 0)
);

CREATE INDEX "bill_adjustments_billId_idx" ON "bill_adjustments"("billId");
CREATE INDEX "bill_adjustments_householdId_idx" ON "bill_adjustments"("householdId");

ALTER TABLE "bill_adjustments" ADD CONSTRAINT "bill_adjustments_householdId_fkey"
  FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bill_adjustments" ADD CONSTRAINT "bill_adjustments_billId_fkey"
  FOREIGN KEY ("billId") REFERENCES "bills"("id") ON DELETE CASCADE ON UPDATE CASCADE;
