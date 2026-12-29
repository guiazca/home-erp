-- Result of the background read of each mailbox, shown to who may read the account (ADR-0055).
ALTER TABLE "mail"."MailAccount"
  ADD COLUMN "lastSyncedAt" TIMESTAMPTZ(6),
  ADD COLUMN "lastSyncAttemptAt" TIMESTAMPTZ(6),
  ADD COLUMN "lastSyncError" TEXT,
  ADD CONSTRAINT "MailAccount_lastSyncError_check" CHECK ("lastSyncError" IN ('RECONNECT', 'REFUSED', 'TEMPORARY'));
