-- Additive: per-household state of each store (ADR-0053 §11). Nothing existing changes.

-- CreateEnum
CREATE TYPE "price_tracking"."PriceTrackingStoreStatus" AS ENUM ('ACTIVE', 'LIMITED', 'DISABLED');

-- CreateEnum
CREATE TYPE "price_tracking"."PriceTrackingStoreImpediment" AS ENUM ('ACCESS_CHALLENGE', 'ACCESS_DENIED');

-- CreateTable
CREATE TABLE "price_tracking"."store_states" (
    "householdId" UUID NOT NULL,
    "storeId" TEXT NOT NULL,
    "status" "price_tracking"."PriceTrackingStoreStatus" NOT NULL,
    "reason" "price_tracking"."PriceTrackingStoreImpediment",
    "since" TIMESTAMPTZ(6),
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "store_states_pkey" PRIMARY KEY ("householdId","storeId")
);

-- AddForeignKey
ALTER TABLE "price_tracking"."store_states" ADD CONSTRAINT "store_states_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;
