-- Central de alertas, fase 1: um alerta é um facto verdadeiro agora; cada pessoa tem a sua leitura.

-- CreateTable
CREATE TABLE "core"."alerts" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "userId" UUID,
    "app" VARCHAR(40) NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "key" VARCHAR(300) NOT NULL,
    "params" JSONB NOT NULL,
    "link" VARCHAR(300) NOT NULL,
    "openedAt" TIMESTAMPTZ(6) NOT NULL,
    "closedAt" TIMESTAMPTZ(6),

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."alert_reads" (
    "alertId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "readAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "alert_reads_pkey" PRIMARY KEY ("alertId","userId")
);

-- CreateIndex
CREATE INDEX "alerts_householdId_closedAt_openedAt_idx" ON "core"."alerts"("householdId", "closedAt", "openedAt");

-- CreateIndex
CREATE UNIQUE INDEX "alerts_householdId_key_key" ON "core"."alerts"("householdId", "key");

-- CreateIndex
CREATE INDEX "alert_reads_userId_idx" ON "core"."alert_reads"("userId");

-- AddForeignKey
ALTER TABLE "core"."alerts" ADD CONSTRAINT "alerts_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."alerts" ADD CONSTRAINT "alerts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."alert_reads" ADD CONSTRAINT "alert_reads_alertId_fkey" FOREIGN KEY ("alertId") REFERENCES "core"."alerts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."alert_reads" ADD CONSTRAINT "alert_reads_userId_fkey" FOREIGN KEY ("userId") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."alert_reads" ADD CONSTRAINT "alert_reads_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

