-- Additive: origin of each price observation (fetch by the system, ai by an MCP client, ADR-0056).
-- CreateEnum
CREATE TYPE "price_tracking"."PriceTrackingObservationOrigin" AS ENUM ('FETCH', 'AI');

-- AlterTable: existing rows are all fetched by the system.
ALTER TABLE "price_tracking"."observations" ADD COLUMN "origin" "price_tracking"."PriceTrackingObservationOrigin" NOT NULL DEFAULT 'FETCH';

-- Repeat-safe reports: the same key never records twice. Null for the prices the system reads.
ALTER TABLE "price_tracking"."observations" ADD COLUMN "idempotencyKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "observations_householdId_idempotencyKey_key" ON "price_tracking"."observations"("householdId", "idempotencyKey");
