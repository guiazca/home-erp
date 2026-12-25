-- Video downloads application: download jobs of a household (private data, ADR-0052, schema "video_downloads").
-- Every row carries householdId; reads must filter by it.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "video_downloads";

-- CreateEnum
CREATE TYPE "video_downloads"."download_job_state" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateTable
CREATE TABLE "video_downloads"."download_jobs" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "sourceUrl" VARCHAR(1000) NOT NULL,
    "formatId" VARCHAR(100) NOT NULL,
    "state" "video_downloads"."download_job_state" NOT NULL DEFAULT 'QUEUED',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "bytes" BIGINT NOT NULL DEFAULT 0,
    "failureReason" VARCHAR(100),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "download_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "download_jobs_householdId_createdAt_idx" ON "video_downloads"."download_jobs"("householdId", "createdAt");
