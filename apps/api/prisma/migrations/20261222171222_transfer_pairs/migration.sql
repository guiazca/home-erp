-- CreateTable
CREATE TABLE "transfer_pairs" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "debitTransactionId" UUID NOT NULL,
    "creditTransactionId" UUID NOT NULL,
    "transferTransactionId" UUID NOT NULL,
    "debitImportedRecordIds" UUID[],
    "creditImportedRecordIds" UUID[],
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByUserId" UUID,
    "reversedAt" TIMESTAMPTZ(6),
    "reversedByUserId" UUID,
    "reversalReason" TEXT,

    CONSTRAINT "transfer_pairs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "transfer_pairs_householdId_idx" ON "transfer_pairs"("householdId");

-- CreateIndex
CREATE INDEX "transfer_pairs_transferTransactionId_idx" ON "transfer_pairs"("transferTransactionId");

-- AddForeignKey
ALTER TABLE "transfer_pairs" ADD CONSTRAINT "transfer_pairs_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_pairs" ADD CONSTRAINT "transfer_pairs_debitTransactionId_fkey" FOREIGN KEY ("debitTransactionId") REFERENCES "transactions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_pairs" ADD CONSTRAINT "transfer_pairs_creditTransactionId_fkey" FOREIGN KEY ("creditTransactionId") REFERENCES "transactions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transfer_pairs" ADD CONSTRAINT "transfer_pairs_transferTransactionId_fkey" FOREIGN KEY ("transferTransactionId") REFERENCES "transactions"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
