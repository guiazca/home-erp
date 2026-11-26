-- Contract terms and provider archiving. Additive; existing rows keep their meaning
-- (fixed price, no discount, zero tolerance).
CREATE TYPE "ContractPriceType" AS ENUM ('FIXED', 'VARIABLE');

ALTER TABLE "contracts"
  ADD COLUMN "priceType" "ContractPriceType" NOT NULL DEFAULT 'FIXED',
  ADD COLUMN "categoryId" UUID,
  ADD COLUMN "discountAmount" DECIMAL(20,6),
  ADD COLUMN "toleranceAmount" DECIMAL(20,6) NOT NULL DEFAULT 0;

ALTER TABLE "contracts" ADD CONSTRAINT "contracts_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "contracts" ADD CONSTRAINT "contracts_discount_positive"
  CHECK ("discountAmount" IS NULL OR "discountAmount" > 0);
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_tolerance_not_negative"
  CHECK ("toleranceAmount" >= 0);

ALTER TABLE "providers" ADD COLUMN "isActive" BOOLEAN NOT NULL DEFAULT true;
