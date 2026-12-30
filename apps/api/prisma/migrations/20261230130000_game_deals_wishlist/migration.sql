-- Game deals wishlist: games a person wants to follow (private data, ADR-0052, schema "game_deals").
-- Every row carries householdId and userId; reads must filter by both.

-- CreateTable
CREATE TABLE "game_deals"."wishlist_entries" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "titleKey" VARCHAR(200) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wishlist_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wishlist_entries_householdId_userId_titleKey_key" ON "game_deals"."wishlist_entries"("householdId", "userId", "titleKey");

-- CreateIndex
CREATE INDEX "wishlist_entries_householdId_userId_idx" ON "game_deals"."wishlist_entries"("householdId", "userId");

-- AddForeignKey
ALTER TABLE "game_deals"."wishlist_entries" ADD CONSTRAINT "wishlist_entries_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;
