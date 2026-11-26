-- A charge that will not arrive can be discarded, with who, when and why (decision D17). Additive.
ALTER TABLE "expected_charges"
  ADD COLUMN "dismissedAt" TIMESTAMPTZ(6),
  ADD COLUMN "dismissedById" UUID,
  ADD COLUMN "dismissReason" TEXT;
