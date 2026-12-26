-- Financial audit FIN-029: indexes for foreign keys that had none, so deleting or joining by them
-- does not read the whole table. No query or calculation changes.

-- CreateIndex
CREATE INDEX "attachments_fileId_idx" ON "core"."attachments"("fileId");

-- CreateIndex
CREATE INDEX "household_invites_personId_idx" ON "core"."household_invites"("personId");

-- CreateIndex
CREATE INDEX "bills_contractId_idx" ON "finance"."bills"("contractId");

-- CreateIndex
CREATE INDEX "budget_lines_categoryId_idx" ON "finance"."budget_lines"("categoryId");

-- CreateIndex
CREATE INDEX "calendar_events_personId_idx" ON "finance"."calendar_events"("personId");

-- CreateIndex
CREATE INDEX "cards_accountId_idx" ON "finance"."cards"("accountId");

-- CreateIndex
CREATE INDEX "cards_institutionId_idx" ON "finance"."cards"("institutionId");

-- CreateIndex
CREATE INDEX "cards_paymentAccountId_idx" ON "finance"."cards"("paymentAccountId");

-- CreateIndex
CREATE INDEX "categories_parentId_idx" ON "finance"."categories"("parentId");

-- CreateIndex
CREATE INDEX "categorization_rules_categoryId_idx" ON "finance"."categorization_rules"("categoryId");

-- CreateIndex
CREATE INDEX "contracts_categoryId_idx" ON "finance"."contracts"("categoryId");

-- CreateIndex
CREATE INDEX "contracts_holderPersonId_idx" ON "finance"."contracts"("holderPersonId");

-- CreateIndex
CREATE INDEX "contracts_providerId_idx" ON "finance"."contracts"("providerId");

-- CreateIndex
CREATE INDEX "contracts_responsiblePersonId_idx" ON "finance"."contracts"("responsiblePersonId");

-- CreateIndex
CREATE INDEX "discrepancies_billId_idx" ON "finance"."discrepancies"("billId");

-- CreateIndex
CREATE INDEX "import_batches_accountId_idx" ON "finance"."import_batches"("accountId");

-- CreateIndex
CREATE INDEX "import_batches_fileId_idx" ON "finance"."import_batches"("fileId");

-- CreateIndex
CREATE INDEX "installment_plans_cardId_idx" ON "finance"."installment_plans"("cardId");

-- CreateIndex
CREATE INDEX "installments_cardStatementId_idx" ON "finance"."installments"("cardStatementId");

-- CreateIndex
CREATE INDEX "investment_portfolios_holderPersonId_idx" ON "finance"."investment_portfolios"("holderPersonId");

-- CreateIndex
CREATE INDEX "investment_portfolios_institutionId_idx" ON "finance"."investment_portfolios"("institutionId");

-- CreateIndex
CREATE INDEX "postings_exchangeRateId_idx" ON "finance"."postings"("exchangeRateId");

-- CreateIndex
CREATE INDEX "recurring_rules_accountId_idx" ON "finance"."recurring_rules"("accountId");

-- CreateIndex
CREATE INDEX "recurring_rules_categoryId_idx" ON "finance"."recurring_rules"("categoryId");

-- CreateIndex
CREATE INDEX "recurring_rules_contractId_idx" ON "finance"."recurring_rules"("contractId");

-- CreateIndex
CREATE INDEX "recurring_rules_responsiblePersonId_idx" ON "finance"."recurring_rules"("responsiblePersonId");

-- CreateIndex
CREATE INDEX "transactions_billId_idx" ON "finance"."transactions"("billId");

-- CreateIndex
CREATE INDEX "transactions_merchantId_idx" ON "finance"."transactions"("merchantId");

-- CreateIndex
CREATE INDEX "transactions_responsiblePersonId_idx" ON "finance"."transactions"("responsiblePersonId");

-- CreateIndex
CREATE INDEX "transfer_pairs_debitTransactionId_idx" ON "finance"."transfer_pairs"("debitTransactionId");

-- CreateIndex
CREATE INDEX "transfer_pairs_creditTransactionId_idx" ON "finance"."transfer_pairs"("creditTransactionId");

