-- A movement can stand for a line of each side's statement (decision D16). Additive.
-- transactions."importedRecordId" stays as the line that created or first took the
-- movement; further lines are linked here, one per account.
CREATE TABLE "imported_record_links" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "importedRecordId" UUID NOT NULL,
    "transactionId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "imported_record_links_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "imported_record_links_importedRecordId_key" ON "imported_record_links"("importedRecordId");
CREATE INDEX "imported_record_links_transactionId_idx" ON "imported_record_links"("transactionId");
CREATE INDEX "imported_record_links_householdId_idx" ON "imported_record_links"("householdId");

ALTER TABLE "imported_record_links" ADD CONSTRAINT "imported_record_links_householdId_fkey"
  FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "imported_record_links" ADD CONSTRAINT "imported_record_links_importedRecordId_fkey"
  FOREIGN KEY ("importedRecordId") REFERENCES "imported_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "imported_record_links" ADD CONSTRAINT "imported_record_links_transactionId_fkey"
  FOREIGN KEY ("transactionId") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Pairs reconciled before this: the note of the movement they became names the two
-- cancelled originals, whose imported lines it now stands for.
INSERT INTO "imported_record_links" ("id", "householdId", "importedRecordId", "transactionId")
SELECT gen_random_uuid(), t."householdId", o."importedRecordId", t."id"
FROM "transactions" t
JOIN "transactions" o ON o."householdId" = t."householdId" AND o."importedRecordId" IS NOT NULL
  AND position(o."id"::text IN t."notes") > 0
WHERE t."kind" IN ('TRANSFER', 'CARD_PAYMENT') AND t."notes" LIKE 'Emparelhadas como transferência (%'
ON CONFLICT ("importedRecordId") DO NOTHING;
