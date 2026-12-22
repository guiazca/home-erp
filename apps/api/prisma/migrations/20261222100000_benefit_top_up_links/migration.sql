-- Decisões sobre a origem dos carregamentos de cartões alimentação (issue #288).
-- Aditiva: só cria uma tabela nova. Não altera transações nem saldos.

-- CreateEnum
CREATE TYPE "BenefitTopUpLinkStatus" AS ENUM ('CONFIRMED', 'REJECTED');

-- CreateTable
CREATE TABLE "benefit_top_up_links" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "topUpId" UUID NOT NULL,
    "bankTransactionId" UUID NOT NULL,
    "matchKind" VARCHAR(40) NOT NULL,
    "status" "BenefitTopUpLinkStatus" NOT NULL,
    "decidedBy" UUID,
    "decidedAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "benefit_top_up_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "benefit_top_up_links_householdId_idx" ON "benefit_top_up_links"("householdId");

-- CreateIndex
CREATE INDEX "benefit_top_up_links_bankTransactionId_idx" ON "benefit_top_up_links"("bankTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "benefit_top_up_links_topUpId_bankTransactionId_key" ON "benefit_top_up_links"("topUpId", "bankTransactionId");

-- AddForeignKey
ALTER TABLE "benefit_top_up_links" ADD CONSTRAINT "benefit_top_up_links_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "benefit_top_up_links" ADD CONSTRAINT "benefit_top_up_links_topUpId_fkey" FOREIGN KEY ("topUpId") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "benefit_top_up_links" ADD CONSTRAINT "benefit_top_up_links_bankTransactionId_fkey" FOREIGN KEY ("bankTransactionId") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

