-- Um limite por (orçamento, categoria, moeda): a mesma categoria pode ter um
-- limite em EUR e outro em BRL. As linhas existentes mantêm-se (já têm moeda).
DROP INDEX "budget_lines_budgetId_categoryId_key";
CREATE UNIQUE INDEX "budget_lines_budgetId_categoryId_currency_key" ON "budget_lines"("budgetId", "categoryId", "currency");
