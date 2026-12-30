-- Additive: senders whose new messages go to the trash as the mailbox is read (ADR-0055, emenda de 30/12/2026).
CREATE TABLE "mail"."MailBlockedSender" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "sender" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailBlockedSender_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MailBlockedSender_accountId_sender_key" ON "mail"."MailBlockedSender"("accountId", "sender");

CREATE INDEX "MailBlockedSender_householdId_accountId_idx" ON "mail"."MailBlockedSender"("householdId", "accountId");

ALTER TABLE "mail"."MailBlockedSender" ADD CONSTRAINT "MailBlockedSender_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "mail"."MailAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
