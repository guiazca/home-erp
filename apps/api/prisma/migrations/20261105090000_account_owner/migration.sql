-- Optional account owner (household member). NULL = joint account.
ALTER TABLE "financial_accounts" ADD COLUMN "ownerMembershipId" UUID;

CREATE INDEX "financial_accounts_ownerMembershipId_idx" ON "financial_accounts"("ownerMembershipId");

ALTER TABLE "financial_accounts"
  ADD CONSTRAINT "financial_accounts_ownerMembershipId_fkey"
  FOREIGN KEY ("ownerMembershipId") REFERENCES "household_memberships"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
