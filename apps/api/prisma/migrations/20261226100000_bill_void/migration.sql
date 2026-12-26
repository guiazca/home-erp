-- Financial audit FIN-004: a service bill registered by mistake can be voided. It stays in the
-- history, with who and why, and stops counting. Additive: every existing bill stays as it is.
ALTER TABLE "finance"."bills" ADD COLUMN "voidedAt" TIMESTAMPTZ(6);
ALTER TABLE "finance"."bills" ADD COLUMN "voidedById" UUID;
ALTER TABLE "finance"."bills" ADD COLUMN "voidReason" TEXT;
