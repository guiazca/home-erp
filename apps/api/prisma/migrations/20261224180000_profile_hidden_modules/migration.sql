-- AlterTable: modules a person hid from their own menu (presentation only; see hidden-modules.ts)
ALTER TABLE "core"."user_preferences" ADD COLUMN "hiddenModules" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
