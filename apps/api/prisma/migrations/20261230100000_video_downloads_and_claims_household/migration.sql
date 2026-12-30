-- Download jobs and claim attempts had no foreign key: rows of a deleted household stayed behind.
DELETE FROM "video_downloads"."download_jobs" j
WHERE NOT EXISTS (SELECT 1 FROM "core"."households" h WHERE h."id" = j."householdId");

DELETE FROM "game_deals"."claim_attempts" a
WHERE NOT EXISTS (SELECT 1 FROM "core"."households" h WHERE h."id" = a."householdId");

ALTER TABLE "video_downloads"."download_jobs"
  ADD CONSTRAINT "download_jobs_householdId_fkey" FOREIGN KEY ("householdId")
  REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "game_deals"."claim_attempts"
  ADD CONSTRAINT "claim_attempts_householdId_fkey" FOREIGN KEY ("householdId")
  REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Two identical requests at the same time could both be accepted. What is already duplicated keeps
-- the most advanced job (finished, then running, then the oldest queued); the others are cancelled.
UPDATE "video_downloads"."download_jobs" j
SET "state" = 'CANCELLED', "updatedAt" = now()
FROM (
  SELECT "id", row_number() OVER (
    PARTITION BY "householdId", "sourceUrl", "formatId"
    ORDER BY CASE "state" WHEN 'COMPLETED' THEN 0 WHEN 'RUNNING' THEN 1 ELSE 2 END, "createdAt", "id"
  ) AS position
  FROM "video_downloads"."download_jobs"
  WHERE "state" IN ('QUEUED', 'RUNNING', 'COMPLETED')
) ranked
WHERE j."id" = ranked."id" AND ranked.position > 1;

CREATE UNIQUE INDEX "download_jobs_active_source_key"
  ON "video_downloads"."download_jobs" ("householdId", "sourceUrl", "formatId")
  WHERE "state" IN ('QUEUED', 'RUNNING', 'COMPLETED');
