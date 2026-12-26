-- Senior review 01b FIN-79: the alert sweep looks up the discrepancies of each bill by billId,
-- a foreign key that had no index (cascade deletes and per-bill audits scanned the whole table).
CREATE INDEX "discrepancies_billId_idx" ON "finance"."discrepancies"("billId");
