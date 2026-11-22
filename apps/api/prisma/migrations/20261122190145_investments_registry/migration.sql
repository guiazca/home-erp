-- CreateEnum
CREATE TYPE "InvestmentAssetClass" AS ENUM ('TESOURO_DIRETO', 'CDB', 'LCI', 'LCA', 'ACAO', 'FII', 'ETF', 'FUNDO', 'OUTRO');

-- CreateEnum
CREATE TYPE "InvestmentRegistryStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateTable
CREATE TABLE "investment_portfolios" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "institutionId" UUID,
    "name" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "InvestmentRegistryStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "investment_portfolios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "investment_assets" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "assetClass" "InvestmentAssetClass" NOT NULL,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "issuer" TEXT,
    "maturityDate" DATE,
    "indexer" TEXT,
    "rateNote" TEXT,
    "status" "InvestmentRegistryStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "investment_assets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "investment_portfolios_householdId_status_idx" ON "investment_portfolios"("householdId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "investment_portfolios_householdId_name_key" ON "investment_portfolios"("householdId", "name");

-- CreateIndex
CREATE INDEX "investment_assets_householdId_status_idx" ON "investment_assets"("householdId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "investment_assets_householdId_assetClass_code_key" ON "investment_assets"("householdId", "assetClass", "code");

-- AddForeignKey
ALTER TABLE "investment_portfolios" ADD CONSTRAINT "investment_portfolios_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_portfolios" ADD CONSTRAINT "investment_portfolios_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "institutions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_assets" ADD CONSTRAINT "investment_assets_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Defesa em profundidade (a aplicação valida primeiro; a base garante).
-- O MVP só admite BRL; ações, FIIs e ETFs têm sempre ticker.
ALTER TABLE "investment_portfolios" ADD CONSTRAINT "investment_portfolios_currency_brl_check" CHECK ("currency" = 'BRL');
ALTER TABLE "investment_assets" ADD CONSTRAINT "investment_assets_currency_brl_check" CHECK ("currency" = 'BRL');
ALTER TABLE "investment_assets" ADD CONSTRAINT "investment_assets_listed_code_check"
  CHECK ("assetClass" NOT IN ('ACAO', 'FII', 'ETF') OR ("code" IS NOT NULL AND length(btrim("code")) > 0));
