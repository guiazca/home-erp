-- CreateTable
CREATE TABLE "mail"."MailMessageMetadata" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "providerMessageId" TEXT NOT NULL,
    "sender" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "receivedAt" TIMESTAMPTZ(6) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "hasAttachments" BOOLEAN NOT NULL,
    "attachmentBytes" BIGINT NOT NULL,
    "listUnsubscribe" TEXT,
    "syncedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailMessageMetadata_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MailMessageMetadata_accountId_providerMessageId_key" ON "mail"."MailMessageMetadata"("accountId", "providerMessageId");

-- CreateIndex
CREATE INDEX "MailMessageMetadata_householdId_accountId_idx" ON "mail"."MailMessageMetadata"("householdId", "accountId");

-- AddForeignKey
ALTER TABLE "mail"."MailMessageMetadata" ADD CONSTRAINT "MailMessageMetadata_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "mail"."MailAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
