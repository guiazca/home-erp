-- Two cross-currency operations on the same day with different effective rates
-- used to collide (HTTP 409). The rate is now part of the unique key; the same
-- rate on the same day is still shared.
DROP INDEX "exchange_rates_fromCurrency_toCurrency_rateDate_source_key";
CREATE UNIQUE INDEX "exchange_rates_fromCurrency_toCurrency_rateDate_source_rate_key"
  ON "exchange_rates"("fromCurrency", "toCurrency", "rateDate", "source", "rate");
