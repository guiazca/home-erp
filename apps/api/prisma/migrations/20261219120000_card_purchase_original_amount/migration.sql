-- AlterTable: valor e moeda originais de compras com cartão em moeda estrangeira (issue #2).
-- Colunas novas e nulas: as linhas existentes não mudam. O lançamento continua a usar
-- o valor faturado na moeda do cartão.
ALTER TABLE "transactions" ADD COLUMN "originalAmount" DECIMAL(20,6),
ADD COLUMN "originalCurrency" CHAR(3);
