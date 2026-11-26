-- Financial calendar: manual events only (derived events are never stored). Additive.
-- CreateEnum
CREATE TYPE "CalendarEventKind" AS ENUM ('TAX', 'INSURANCE', 'OTHER');

-- CreateEnum
CREATE TYPE "CalendarOccurrenceStatus" AS ENUM ('PAID', 'CANCELLED');

-- CreateTable
CREATE TABLE "calendar_events" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "kind" "CalendarEventKind" NOT NULL DEFAULT 'OTHER',
    "description" TEXT,
    "startDate" DATE NOT NULL,
    "frequency" "Frequency",
    "endDate" DATE,
    "amount" DECIMAL(20,6),
    "currency" CHAR(3),
    "amountIsEstimate" BOOLEAN NOT NULL DEFAULT true,
    "personId" UUID,
    "isCancelled" BOOLEAN NOT NULL DEFAULT false,
    "idempotencyKey" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "calendar_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_event_overrides" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "nominalDate" DATE NOT NULL,
    "movedTo" DATE,
    "status" "CalendarOccurrenceStatus",
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "calendar_event_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "calendar_events_householdId_startDate_idx" ON "calendar_events"("householdId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_events_householdId_idempotencyKey_key" ON "calendar_events"("householdId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_event_overrides_eventId_nominalDate_key" ON "calendar_event_overrides"("eventId", "nominalDate");

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_personId_fkey" FOREIGN KEY ("personId") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_event_overrides" ADD CONSTRAINT "calendar_event_overrides_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "calendar_events"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_amount_with_currency"
  CHECK (("amount" IS NULL) = ("currency" IS NULL));
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_amount_positive"
  CHECK ("amount" IS NULL OR "amount" > 0);
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_period_ordered"
  CHECK ("endDate" IS NULL OR "endDate" >= "startDate");
