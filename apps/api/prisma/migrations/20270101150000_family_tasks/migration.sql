-- Family tasks application (ADR-0065): one shared list per household, in its own schema.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "family_tasks";

-- CreateEnum
CREATE TYPE "family_tasks"."task_status" AS ENUM ('PLANNED', 'DONE');

-- CreateTable
CREATE TABLE "family_tasks"."tasks" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "titleKey" VARCHAR(400) NOT NULL,
    "status" "family_tasks"."task_status" NOT NULL DEFAULT 'PLANNED',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID NOT NULL,
    "createdByAi" BOOLEAN NOT NULL DEFAULT false,
    "doneAt" TIMESTAMPTZ(6),
    "doneById" UUID,

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tasks_done_state" CHECK (("status" = 'DONE') = ("doneAt" IS NOT NULL))
);

-- CreateIndex
CREATE INDEX "tasks_householdId_status_doneAt_idx" ON "family_tasks"."tasks"("householdId", "status", "doneAt");

-- The same task is planned once. After it is done, it may be planned again.
CREATE UNIQUE INDEX "tasks_planned_title_key" ON "family_tasks"."tasks"("householdId", "titleKey") WHERE "status" = 'PLANNED';

-- AddForeignKey
ALTER TABLE "family_tasks"."tasks" ADD CONSTRAINT "tasks_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- API credential that opens the family tasks and nothing else.
ALTER TABLE "core"."sessions" ADD COLUMN "apiFamilyTasks" BOOLEAN NOT NULL DEFAULT false;
