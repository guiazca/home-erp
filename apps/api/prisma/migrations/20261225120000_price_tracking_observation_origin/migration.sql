-- Additive: origin of each price observation (fetch by the system, ai by an MCP client, ADR-0056).
-- CreateEnum
CREATE TYPE "price_tracking"."PriceTrackingObservationOrigin" AS ENUM ('FETCH', 'AI');

-- AlterTable: existing rows are all fetched by the system.
ALTER TABLE "price_tracking"."observations" ADD COLUMN "origin" "price_tracking"."PriceTrackingObservationOrigin" NOT NULL DEFAULT 'FETCH';
