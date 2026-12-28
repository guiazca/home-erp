-- CreateTable
CREATE TABLE "core"."credential_vault_entries" (
    "householdId" UUID NOT NULL,
    "service" VARCHAR(64) NOT NULL,
    "accountRef" VARCHAR(128) NOT NULL,
    "payloadCipher" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "credential_vault_entries_pkey" PRIMARY KEY ("householdId","service","accountRef")
);

-- CreateIndex
CREATE INDEX "credential_vault_entries_householdId_idx" ON "core"."credential_vault_entries"("householdId");

-- AddForeignKey
ALTER TABLE "core"."credential_vault_entries" ADD CONSTRAINT "credential_vault_entries_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;
