-- The currency decides whether an offer can be claimed, so it is kept instead of assumed.
-- Rows from before this column were read from the store in euros (country=PT); the next read rewrites them.
ALTER TABLE "game_deals"."free_offer_catalog_entries"
  ADD COLUMN "currency" VARCHAR(3) NOT NULL DEFAULT 'EUR';
