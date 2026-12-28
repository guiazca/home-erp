-- Video downloads: whole-number progress of a running attempt, written by the executor.
-- Nullable: NULL when unknown, not running, or not yet reported. Adds a column only; no data is rewritten.

-- AlterTable
ALTER TABLE "video_downloads"."download_jobs" ADD COLUMN "progressPercent" SMALLINT;
