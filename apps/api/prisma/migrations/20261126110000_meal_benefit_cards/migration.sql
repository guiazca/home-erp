-- Meal benefit cards (ADR-0017). Additive only.
ALTER TYPE "AccountType" ADD VALUE 'MEAL_BENEFIT';
ALTER TYPE "TransactionKind" ADD VALUE 'BENEFIT_LOAD';

ALTER TABLE "transactions" ADD COLUMN "reversalOfId" UUID;

CREATE INDEX "transactions_reversalOfId_idx" ON "transactions"("reversalOfId");

ALTER TABLE "transactions" ADD CONSTRAINT "transactions_reversalOfId_fkey"
  FOREIGN KEY ("reversalOfId") REFERENCES "transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
