-- A bank debit may pay several bills (and a bill may be paid by several debits).
-- Additive. The old "transactions"."billId" column is left untouched.
CREATE TABLE "bill_payments" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "billId" UUID NOT NULL,
    "transactionId" UUID NOT NULL,
    "amount" DECIMAL(20,6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,

    CONSTRAINT "bill_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bill_payments_amount_positive" CHECK ("amount" > 0)
);

CREATE UNIQUE INDEX "bill_payments_billId_transactionId_key" ON "bill_payments"("billId", "transactionId");
CREATE INDEX "bill_payments_transactionId_idx" ON "bill_payments"("transactionId");
CREATE INDEX "bill_payments_householdId_idx" ON "bill_payments"("householdId");

ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_billId_fkey" FOREIGN KEY ("billId") REFERENCES "bills"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill the existing one-to-one links with the whole amount charged in the
-- bill currency. The id reuses the transaction id: one link existed per debit.
INSERT INTO "bill_payments" ("id", "householdId", "billId", "transactionId", "amount", "createdAt")
SELECT t."id", t."householdId", t."billId", t."id", p."amount", t."updatedAt"
FROM "transactions" t
JOIN "bills" b ON b."id" = t."billId" AND b."householdId" = t."householdId"
JOIN "postings" p ON p."transactionId" = t."id" AND p."categoryId" IS NOT NULL AND p."currency" = b."currency"
WHERE t."billId" IS NOT NULL AND p."amount" > 0;
