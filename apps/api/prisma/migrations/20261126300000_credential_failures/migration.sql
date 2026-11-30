-- Failed attempts at a secret survive a restart of the API (ADR-0025). Additive.
CREATE TABLE "credential_failures" (
    "id" UUID NOT NULL,
    "accountKey" CHAR(64),
    "addressKey" CHAR(64) NOT NULL,
    "failedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "credential_failures_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "credential_failures_failedAt_idx" ON "credential_failures"("failedAt");
CREATE INDEX "credential_failures_accountKey_idx" ON "credential_failures"("accountKey");
