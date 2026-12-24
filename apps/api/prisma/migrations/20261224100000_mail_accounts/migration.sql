-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "mail";

-- CreateEnum
CREATE TYPE "mail"."MailProvider" AS ENUM ('GMAIL', 'OUTLOOK');

-- CreateEnum
CREATE TYPE "mail"."MailAccountStatus" AS ENUM ('CONNECTED', 'DISCONNECTED');

-- CreateTable
CREATE TABLE "mail"."MailAccount" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "holderPersonId" UUID NOT NULL,
    "provider" "mail"."MailProvider" NOT NULL,
    "label" TEXT NOT NULL,
    "providerAccountRef" TEXT,
    "status" "mail"."MailAccountStatus" NOT NULL DEFAULT 'CONNECTED',
    "ownerVisible" BOOLEAN NOT NULL DEFAULT false,
    "connectedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disconnectedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "MailAccount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MailAccount_householdId_idx" ON "mail"."MailAccount"("householdId");

-- AddForeignKey
ALTER TABLE "mail"."MailAccount" ADD CONSTRAINT "MailAccount_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "core"."households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mail"."MailAccount" ADD CONSTRAINT "MailAccount_holderPersonId_fkey" FOREIGN KEY ("holderPersonId") REFERENCES "core"."people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

