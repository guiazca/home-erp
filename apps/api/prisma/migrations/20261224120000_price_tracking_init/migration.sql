-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "price_tracking";

-- CreateEnum
CREATE TYPE "price_tracking"."PriceTrackingAvailability" AS ENUM ('IN_STOCK', 'OUT_OF_STOCK', 'PRE_ORDER', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "price_tracking"."PriceTrackingItemStatus" AS ENUM ('ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "price_tracking"."PriceTrackingAlertReason" AS ENUM ('TARGET_REACHED');

-- CreateTable
CREATE TABLE "price_tracking"."items" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "storeKey" TEXT NOT NULL,
    "name" TEXT,
    "imageUrl" TEXT,
    "currency" CHAR(3),
    "lastPrice" DECIMAL(20,6),
    "availability" "price_tracking"."PriceTrackingAvailability" NOT NULL DEFAULT 'UNKNOWN',
    "status" "price_tracking"."PriceTrackingItemStatus" NOT NULL DEFAULT 'ACTIVE',
    "targetPrice" DECIMAL(20,6),
    "targetCurrency" CHAR(3),
    "lastCheckedAt" TIMESTAMPTZ(6),
    "lastFailureReason" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_tracking"."observations" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "price" DECIMAL(20,6) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "availability" "price_tracking"."PriceTrackingAvailability" NOT NULL,
    "checkedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "observations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_tracking"."alerts" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "itemId" UUID NOT NULL,
    "reason" "price_tracking"."PriceTrackingAlertReason" NOT NULL,
    "price" DECIMAL(20,6) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMPTZ(6),

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "items_householdId_status_idx" ON "price_tracking"."items"("householdId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "items_householdId_sourceUrl_key" ON "price_tracking"."items"("householdId", "sourceUrl");

-- CreateIndex
CREATE INDEX "observations_itemId_checkedAt_idx" ON "price_tracking"."observations"("itemId", "checkedAt");

-- CreateIndex
CREATE INDEX "observations_householdId_idx" ON "price_tracking"."observations"("householdId");

-- CreateIndex
CREATE INDEX "alerts_householdId_readAt_idx" ON "price_tracking"."alerts"("householdId", "readAt");

-- AddForeignKey
ALTER TABLE "price_tracking"."items" ADD CONSTRAINT "items_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_tracking"."observations" ADD CONSTRAINT "observations_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_tracking"."observations" ADD CONSTRAINT "observations_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "price_tracking"."items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_tracking"."alerts" ADD CONSTRAINT "alerts_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "price_tracking"."alerts" ADD CONSTRAINT "alerts_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "price_tracking"."items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

