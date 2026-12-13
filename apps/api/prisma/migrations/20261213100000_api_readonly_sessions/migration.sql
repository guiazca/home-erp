-- Read-only API credentials for AI clients (ADR-0032). Additive: existing sessions stay browser sessions.
ALTER TABLE "sessions" ADD COLUMN "apiReadOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "sessions" ADD COLUMN "apiHouseholdId" UUID;
