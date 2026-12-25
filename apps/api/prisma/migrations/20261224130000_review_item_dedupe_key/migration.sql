-- AlterTable: a stable key that identifies an inbox alert, whatever the language of its title (FIN-17).
-- Nullable and additive: alerts created before it keep working through the title match.
ALTER TABLE "finance"."review_items" ADD COLUMN "dedupeKey" TEXT;
