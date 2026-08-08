-- Invariantes financeiros aplicados na base de dados.
--
-- Uma regra que dependa apenas de disciplina no código acaba violada.
-- Ver docs/constitution/03-security-invariants.md e ADR-0013.

-- 1. Uma Posting toca exatamente UMA de conta real ou categoria.
--    Sem isto, uma linha órfã ou com ambas quebraria os relatórios em silêncio.
ALTER TABLE "postings"
  ADD CONSTRAINT "postings_exactly_one_target"
  CHECK (
    ("accountId" IS NOT NULL AND "categoryId" IS NULL)
    OR
    ("accountId" IS NULL AND "categoryId" IS NOT NULL)
  );

-- 2. Uma Posting nunca tem montante zero. Uma linha de zero não é um movimento.
ALTER TABLE "postings"
  ADD CONSTRAINT "postings_amount_not_zero"
  CHECK ("amount" <> 0);

-- 3. Conversão coerente: ou existem os três campos de conversão, ou nenhum.
ALTER TABLE "postings"
  ADD CONSTRAINT "postings_conversion_complete"
  CHECK (
    ("baseAmount" IS NULL AND "baseCurrency" IS NULL)
    OR
    ("baseAmount" IS NOT NULL AND "baseCurrency" IS NOT NULL)
  );

-- 4. Códigos de moeda ISO 4217 em maiúsculas. Impede "eur" e "Eur" coexistirem.
ALTER TABLE "postings"
  ADD CONSTRAINT "postings_currency_uppercase"
  CHECK ("currency" = UPPER("currency"));

ALTER TABLE "financial_accounts"
  ADD CONSTRAINT "financial_accounts_currency_uppercase"
  CHECK ("currency" = UPPER("currency"));

-- 5. Taxa de câmbio positiva. Uma taxa zero ou negativa não tem significado.
ALTER TABLE "exchange_rates"
  ADD CONSTRAINT "exchange_rates_rate_positive"
  CHECK ("rate" > 0);

-- 6. Ciclos de cartão coerentes.
ALTER TABLE "cards"
  ADD CONSTRAINT "cards_closing_day_range"
  CHECK ("closingDay" BETWEEN 1 AND 31);

ALTER TABLE "cards"
  ADD CONSTRAINT "cards_due_day_range"
  CHECK ("dueDay" BETWEEN 1 AND 31);

ALTER TABLE "card_statements"
  ADD CONSTRAINT "card_statements_period_ordered"
  CHECK ("periodEnd" >= "periodStart");

-- 7. Parcelamentos com pelo menos uma parcela e sequência válida.
ALTER TABLE "installment_plans"
  ADD CONSTRAINT "installment_plans_count_positive"
  CHECK ("installmentCount" >= 1);

ALTER TABLE "installments"
  ADD CONSTRAINT "installments_sequence_positive"
  CHECK ("sequence" >= 1);

-- 8. Períodos de fatura e de orçamento ordenados.
ALTER TABLE "bills"
  ADD CONSTRAINT "bills_period_ordered"
  CHECK ("periodEnd" >= "periodStart");

ALTER TABLE "budgets"
  ADD CONSTRAINT "budgets_period_ordered"
  CHECK ("periodEnd" >= "periodStart");
