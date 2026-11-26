-- Refund links (ADR-0019): part of a credit identified as the refund of an expense.
-- Additive: no existing table, row or enum changes.
-- CreateTable
CREATE TABLE "transaction_refund_links" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "creditTransactionId" UUID NOT NULL,
    "expenseTransactionId" UUID NOT NULL,
    "amount" DECIMAL(20,6) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByUserId" UUID,
    "unlinkedAt" TIMESTAMPTZ(6),
    "unlinkedByUserId" UUID,
    "unlinkReason" TEXT,

    CONSTRAINT "transaction_refund_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transaction_refund_links_householdId_idx" ON "transaction_refund_links"("householdId");

-- CreateIndex
CREATE INDEX "transaction_refund_links_creditTransactionId_idx" ON "transaction_refund_links"("creditTransactionId");

-- CreateIndex
CREATE INDEX "transaction_refund_links_expenseTransactionId_idx" ON "transaction_refund_links"("expenseTransactionId");

-- AddForeignKey
ALTER TABLE "transaction_refund_links" ADD CONSTRAINT "transaction_refund_links_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_refund_links" ADD CONSTRAINT "transaction_refund_links_creditTransactionId_fkey" FOREIGN KEY ("creditTransactionId") REFERENCES "transactions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_refund_links" ADD CONSTRAINT "transaction_refund_links_expenseTransactionId_fkey" FOREIGN KEY ("expenseTransactionId") REFERENCES "transactions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;


-- A link is positive, never joins a transaction to itself, and is only ever
-- undone with a moment and a reason.
ALTER TABLE "transaction_refund_links" ADD CONSTRAINT "transaction_refund_links_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "transaction_refund_links" ADD CONSTRAINT "transaction_refund_links_distinct" CHECK ("creditTransactionId" <> "expenseTransactionId");
ALTER TABLE "transaction_refund_links" ADD CONSTRAINT "transaction_refund_links_unlink_reason" CHECK (("unlinkedAt" IS NULL) = ("unlinkReason" IS NULL));

-- Backstop for the row locks: one active link per credit and expense.
CREATE UNIQUE INDEX "transaction_refund_links_active_pair_key" ON "transaction_refund_links"("creditTransactionId", "expenseTransactionId") WHERE "unlinkedAt" IS NULL;
