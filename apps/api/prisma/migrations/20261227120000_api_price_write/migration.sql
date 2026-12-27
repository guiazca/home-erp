-- Additive (ADR-0056): read-only API credential that may append AI-reported prices.
ALTER TABLE "core"."sessions" ADD COLUMN "apiPriceWrite" BOOLEAN NOT NULL DEFAULT false;
