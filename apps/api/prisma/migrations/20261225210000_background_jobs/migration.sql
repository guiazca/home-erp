-- Additive: background job queue (ADR-0011). Not used by any module yet.
-- CreateTable
CREATE TABLE "core"."jobs" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "runAfter" TIMESTAMPTZ(6) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMPTZ(6),
    "lastError" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "jobs_status_runAfter_idx" ON "core"."jobs"("status", "runAfter");

-- CreateIndex
CREATE INDEX "jobs_householdId_idx" ON "core"."jobs"("householdId");

-- AddForeignKey
ALTER TABLE "core"."jobs" ADD CONSTRAINT "jobs_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- AddCheck: the closed set of states the queue code knows.
ALTER TABLE "core"."jobs" ADD CONSTRAINT "jobs_status_check" CHECK ("status" IN ('queued', 'running', 'done', 'dead'));
