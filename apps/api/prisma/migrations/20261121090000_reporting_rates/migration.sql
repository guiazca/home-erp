-- Manual exchange rates used only by reports (append-only; not the effective
-- rate of any currency exchange operation).
CREATE TABLE "reporting_rates" (
  "id" UUID NOT NULL,
  "householdId" UUID NOT NULL,
  "fromCurrency" CHAR(3) NOT NULL,
  "toCurrency" CHAR(3) NOT NULL,
  "rate" DECIMAL(24,12) NOT NULL,
  "referenceDate" DATE NOT NULL,
  "source" TEXT NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "reporting_rates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reporting_rates_rate_positive" CHECK ("rate" > 0),
  CONSTRAINT "reporting_rates_distinct_currencies" CHECK ("fromCurrency" <> "toCurrency")
);

CREATE INDEX "reporting_rates_householdId_fromCurrency_toCurrency_referen_idx"
  ON "reporting_rates"("householdId", "fromCurrency", "toCurrency", "referenceDate");

ALTER TABLE "reporting_rates"
  ADD CONSTRAINT "reporting_rates_householdId_fkey"
  FOREIGN KEY ("householdId") REFERENCES "households"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
