-- Price terms of a contract by the date they start to apply (decision D13). Additive.
CREATE TABLE "contract_price_versions" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "contractId" UUID NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "priceType" "ContractPriceType" NOT NULL,
    "contractedAmount" DECIMAL(20,6),
    "discountAmount" DECIMAL(20,6),
    "discountEndsOn" DATE,
    "toleranceAmount" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,
    "supersededAt" TIMESTAMPTZ(6),

    CONSTRAINT "contract_price_versions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "contract_price_versions_contractId_idx" ON "contract_price_versions"("contractId");
CREATE INDEX "contract_price_versions_householdId_idx" ON "contract_price_versions"("householdId");
-- One version in force per start date; a correction keeps the replaced one.
CREATE UNIQUE INDEX "contract_price_versions_one_per_date" ON "contract_price_versions"("contractId", "effectiveFrom") WHERE "supersededAt" IS NULL;

ALTER TABLE "contract_price_versions" ADD CONSTRAINT "contract_price_versions_householdId_fkey"
  FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "contract_price_versions" ADD CONSTRAINT "contract_price_versions_contractId_fkey"
  FOREIGN KEY ("contractId") REFERENCES "contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Existing contracts: today's terms, from their start. Earlier edits kept no
-- dated history, so they cannot be reconstructed.
INSERT INTO "contract_price_versions"
  ("id", "householdId", "contractId", "effectiveFrom", "priceType", "contractedAmount", "discountAmount", "discountEndsOn", "toleranceAmount")
SELECT gen_random_uuid(), "householdId", "id", "startDate", "priceType", "contractedAmount", "discountAmount", "promoEndsOn", "toleranceAmount"
FROM "contracts";
