-- CreateTable
CREATE TABLE "mail"."MailPendingGmailAuthorization" (
    "state" TEXT NOT NULL,
    "householdId" UUID NOT NULL,
    "holderPersonId" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "codeVerifier" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MailPendingGmailAuthorization_pkey" PRIMARY KEY ("state")
);

-- CreateTable
CREATE TABLE "mail"."MailGmailToken" (
    "accountId" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "accessCipher" TEXT NOT NULL,
    "refreshCipher" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "MailGmailToken_pkey" PRIMARY KEY ("accountId")
);

-- CreateIndex
CREATE INDEX "MailPendingGmailAuthorization_expiresAt_idx" ON "mail"."MailPendingGmailAuthorization"("expiresAt");

-- CreateIndex
CREATE INDEX "MailGmailToken_householdId_idx" ON "mail"."MailGmailToken"("householdId");

-- AddForeignKey
ALTER TABLE "mail"."MailPendingGmailAuthorization" ADD CONSTRAINT "MailPendingGmailAuthorization_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "mail"."MailAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mail"."MailGmailToken" ADD CONSTRAINT "MailGmailToken_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "mail"."MailAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
