-- Game deals application: public catalogue of free offers (ADR-0052, schema "game_deals").
-- Public store data only: no householdId. Private data of this application comes later.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "game_deals";

-- CreateEnum
CREATE TYPE "game_deals"."free_offer_kind" AS ENUM ('PERMANENT', 'TEMPORARY', 'TRIAL');

-- CreateTable
CREATE TABLE "game_deals"."free_offer_catalog_entries" (
    "key" VARCHAR(200) NOT NULL,
    "supplier" VARCHAR(50) NOT NULL,
    "supplierId" VARCHAR(200) NOT NULL,
    "title" VARCHAR(300) NOT NULL,
    "url" VARCHAR(1000) NOT NULL,
    "kind" "game_deals"."free_offer_kind" NOT NULL,
    "startsAt" TIMESTAMPTZ(6),
    "endsAt" TIMESTAMPTZ(6),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "lastSeenAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "free_offer_catalog_entries_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "free_offer_catalog_entries_supplier_active_idx" ON "game_deals"."free_offer_catalog_entries"("supplier", "active");
