-- Game deals application: claim attempts of a household (private data, ADR-0052, schema "game_deals").
-- Every row carries householdId; reads must filter by it.

-- CreateEnum
CREATE TYPE "game_deals"."claim_status" AS ENUM ('CLAIMED', 'ALREADY_OWNED', 'FAILED', 'NEEDS_INTERVENTION');

-- CreateTable
CREATE TABLE "game_deals"."claim_attempts" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "accountRef" VARCHAR(200) NOT NULL,
    "supplier" VARCHAR(50) NOT NULL,
    "offerKey" VARCHAR(200) NOT NULL,
    "status" "game_deals"."claim_status" NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "errorCode" VARCHAR(100),
    "occurredAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "claim_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "claim_attempts_householdId_occurredAt_idx" ON "game_deals"."claim_attempts"("householdId", "occurredAt");
