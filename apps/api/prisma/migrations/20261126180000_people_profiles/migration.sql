-- People, invitations and personal preferences (ADR-0018). Additive: no existing
-- column is changed or dropped, so history is preserved.

-- AlterTable
ALTER TABLE "household_memberships" ADD COLUMN     "personId" UUID;

-- AlterTable
ALTER TABLE "financial_accounts" ADD COLUMN     "holderPersonId" UUID;

-- AlterTable
ALTER TABLE "transactions" ADD COLUMN     "responsiblePersonId" UUID;

-- AlterTable
ALTER TABLE "recurring_rules" ADD COLUMN     "responsiblePersonId" UUID;

-- AlterTable
ALTER TABLE "contracts" ADD COLUMN     "holderPersonId" UUID,
ADD COLUMN     "responsiblePersonId" UUID;

-- AlterTable
ALTER TABLE "investment_portfolios" ADD COLUMN     "holderPersonId" UUID;

-- CreateTable
CREATE TABLE "people" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "displayName" TEXT NOT NULL,
    "relationship" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "people_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "household_invites" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "personId" UUID,
    "email" TEXT,
    "role" TEXT NOT NULL DEFAULT 'MEMBER',
    "createdById" UUID NOT NULL,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(6),
    "acceptedById" UUID,
    "revokedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "household_invites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_preferences" (
    "userId" UUID NOT NULL,
    "country" CHAR(2),
    "language" TEXT,
    "currency" CHAR(3),
    "timezone" TEXT,
    "startPage" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_preferences_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "people_householdId_isActive_idx" ON "people"("householdId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "household_invites_tokenHash_key" ON "household_invites"("tokenHash");

-- CreateIndex
CREATE INDEX "household_invites_householdId_idx" ON "household_invites"("householdId");

-- CreateIndex
CREATE UNIQUE INDEX "household_memberships_personId_key" ON "household_memberships"("personId");

-- CreateIndex
CREATE INDEX "financial_accounts_holderPersonId_idx" ON "financial_accounts"("holderPersonId");

-- AddForeignKey
ALTER TABLE "household_memberships" ADD CONSTRAINT "household_memberships_personId_fkey" FOREIGN KEY ("personId") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "people" ADD CONSTRAINT "people_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_invites" ADD CONSTRAINT "household_invites_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "household_invites" ADD CONSTRAINT "household_invites_personId_fkey" FOREIGN KEY ("personId") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_holderPersonId_fkey" FOREIGN KEY ("holderPersonId") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_responsiblePersonId_fkey" FOREIGN KEY ("responsiblePersonId") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_rules" ADD CONSTRAINT "recurring_rules_responsiblePersonId_fkey" FOREIGN KEY ("responsiblePersonId") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_holderPersonId_fkey" FOREIGN KEY ("holderPersonId") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_responsiblePersonId_fkey" FOREIGN KEY ("responsiblePersonId") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "investment_portfolios" ADD CONSTRAINT "investment_portfolios_holderPersonId_fkey" FOREIGN KEY ("holderPersonId") REFERENCES "people"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Backfill. Each existing member becomes a person with the SAME id as the
-- membership, so the mapping is deterministic and can be checked row by row.
INSERT INTO "people" ("id", "householdId", "displayName", "createdAt", "updatedAt")
SELECT m."id", m."householdId", u."displayName", m."createdAt", CURRENT_TIMESTAMP
FROM "household_memberships" m
JOIN "users" u ON u."id" = m."userId";

UPDATE "household_memberships" SET "personId" = "id";

-- Account holders. "ownerMembershipId" stays as it was, for verification.
UPDATE "financial_accounts" a SET "holderPersonId" = a."ownerMembershipId"
WHERE a."ownerMembershipId" IS NOT NULL
  AND EXISTS (SELECT 1 FROM "people" p WHERE p."id" = a."ownerMembershipId" AND p."householdId" = a."householdId");
