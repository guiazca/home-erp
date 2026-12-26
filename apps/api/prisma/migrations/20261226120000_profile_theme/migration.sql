-- AlterTable: the theme the person chose on their account (null: keep the device's choice)
ALTER TABLE "core"."user_preferences" ADD COLUMN "theme" TEXT;
